import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerSecureIdMonetization } from "../server/secureid-monetization.js";

test("SecureID monetization is owner/MFA-only, paise-based, idempotent and keeps sponsorships labelled", async t => {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE institution_subscriptions(institution_id TEXT PRIMARY KEY,plan_key TEXT NOT NULL,status TEXT NOT NULL,features_json TEXT NOT NULL DEFAULT '[]',starts_at TEXT,ends_at TEXT,updated_by TEXT,updated_at TEXT NOT NULL);
    CREATE TABLE secure_documents(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,size_bytes INTEGER NOT NULL,deleted_at INTEGER);
    INSERT INTO users VALUES('owner','owner@example.test'),('user','user@example.test');
    INSERT INTO institutions VALUES('college-a','College A','2026-01-01');
    INSERT INTO institution_subscriptions(institution_id,plan_key,status,features_json,starts_at,updated_at) VALUES('college-a','school-pilot','pilot','["hostel","scholarship"]','2026-01-01','2026-01-01');
  `);
  const app = express();
  app.use(express.json());
  app.use((req,res,next) => {
    req.user = { id: req.get("x-user") || "", role: req.get("x-role") || "user", mfaVerified: req.get("x-mfa") !== "false" };
    next();
  });
  const requireAuth = (req,res,next) => req.user.id ? next() : res.status(401).json({success:false});
  const requireMfaProduction = (req,res,next) => req.user.mfaVerified ? next() : res.status(403).json({success:false});
  registerSecureIdMonetization({app,database,requireAuth,requireMfaProduction,enforceSameOrigin:(req,res,next)=>next()});
  app.use((error,req,res,next) => res.status(500).json({success:false,message:error.message}));
  const server = app.listen(0,"127.0.0.1");
  await new Promise(resolve => server.once("listening",resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); database.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = (role="owner",mfa=true) => ({ "x-user": role === "owner" ? "owner" : "user", "x-role": role, "x-mfa": String(mfa), "content-type": "application/json" });

  const forbidden = await fetch(base + "/api/admin/monetization/overview", {headers:headers("user")});
  assert.equal(forbidden.status,403);
  const noMfa = await fetch(base + "/api/admin/monetization/overview", {headers:headers("owner",false)});
  assert.equal(noMfa.status,403);
  const hiddenPlans = await fetch(base + "/api/admin/monetization/plans", {headers:headers("user")});
  assert.equal(hiddenPlans.status,403);
  const planResponse = await fetch(base + "/api/admin/monetization/plans", {headers:headers()});
  assert.equal(planResponse.status,200);
  const planData = await planResponse.json();
  assert.equal(planData.billingEnabled,false);
  assert.equal(planData.plans.length,4);
  assert.ok(planData.plans.every(plan => plan.status === "draft"));
  assert.equal(planData.plans.find(plan => plan.planKey === "starter").pricePaise,299900);
  assert.equal(planData.plans.find(plan => plan.planKey === "growth").pricePaise,599900);
  assert.equal(planData.plans.find(plan => plan.planKey === "enterprise").quoteOnly,true);
  const subscriptionResponse = await fetch(base + "/api/admin/monetization/subscriptions", {headers:headers()});
  assert.equal(subscriptionResponse.status,200);
  const subscriptionData = await subscriptionResponse.json();
  assert.equal(subscriptionData.billingEnabled,false);
  assert.equal(subscriptionData.subscriptions.length,1);
  assert.equal(subscriptionData.subscriptions[0].institutionName,"College A");
  assert.equal(subscriptionData.subscriptions[0].status,"pilot");
  const hiddenSubscriptions = await fetch(base + "/api/admin/monetization/subscriptions", {headers:headers("user")});
  assert.equal(hiddenSubscriptions.status,403);

  const overview = await fetch(base + "/api/admin/monetization/overview", {headers:headers()});
  assert.equal(overview.status,200);
  const summary = await overview.json();
  assert.equal(summary.livePaymentsEnabled,false);
  assert.equal(summary.billingMode,"manual_ledger_only");
  assert.equal(Object.hasOwn(summary,"plans"),false);

  const payload = {category:"admission_service_fee",status:"pending",amountPaise:15000,institutionId:"college-a",description:"Agreed fee for confirmed admission",reference:"ADM-2026-001",idempotencyKey:"admission-fee-2026-001"};
  const createdResponse = await fetch(base + "/api/admin/monetization/entries",{method:"POST",headers:headers(),body:JSON.stringify(payload)});
  assert.equal(createdResponse.status,201,await createdResponse.clone().text());
  const created = (await createdResponse.json()).entry;
  assert.equal(created.amountPaise,15000);
  assert.equal(created.status,"pending");

  const duplicate = await fetch(base + "/api/admin/monetization/entries",{method:"POST",headers:headers(),body:JSON.stringify(payload)});
  assert.equal(duplicate.status,409);
  const invalid = await fetch(base + "/api/admin/monetization/entries",{method:"POST",headers:headers(),body:JSON.stringify({...payload,amountPaise:1.25,idempotencyKey:"admission-fee-2026-002"})});
  assert.equal(invalid.status,400);

  const paid = await fetch(base + "/api/admin/monetization/entries/"+created.id,{method:"PATCH",headers:headers(),body:JSON.stringify({status:"paid"})});
  assert.equal(paid.status,200);
  const updatedOverview = await (await fetch(base + "/api/admin/monetization/overview",{headers:headers()})).json();
  assert.equal(updatedOverview.totals.paidPaise,15000);

  const sponsor = await fetch(base + "/api/admin/monetization/sponsorships",{method:"POST",headers:headers(),body:JSON.stringify({sponsorName:"Learning Partner",campaignName:"Scholarship Awareness",placementKey:"public_home",creativeText:"Learn more about SecureID.",destinationUrl:"https://example.org/secureid"})});
  assert.equal(sponsor.status,201);
  const sponsorData = (await sponsor.json()).sponsorship;
  assert.equal(sponsorData.placementLabel,"Sponsored");
  assert.equal(sponsorData.status,"draft");
  const hiddenDraft = await (await fetch(base + "/api/sponsorships/placements/public_home")).json();
  assert.equal(hiddenDraft.campaigns.length,0,"draft campaigns are never publicly delivered");
  const invalidPlacement = await fetch(base + "/api/admin/monetization/sponsorships",{
    method:"POST",headers:headers(),body:JSON.stringify({sponsorName:"Bad",campaignName:"Bad",placementKey:"document_vault",creativeText:"Private targeting",destinationUrl:"https://example.org"})
  });
  assert.equal(invalidPlacement.status,400,"private placements are not allowed");
  const invalidUrl = await fetch(base + "/api/admin/monetization/sponsorships",{
    method:"POST",headers:headers(),body:JSON.stringify({sponsorName:"Bad",campaignName:"Bad",placementKey:"public_home",creativeText:"Message",destinationUrl:"http://example.org"})
  });
  assert.equal(invalidUrl.status,400,"non-HTTPS destinations are rejected");
  const createdFull = await fetch(base + "/api/admin/monetization/sponsorships",{
    method:"POST",headers:headers(),body:JSON.stringify({sponsorName:"Learning Partner",campaignName:"Scholarship Awareness",placementKey:"scholarships_info",creativeText:"Explore this scholarship information.",destinationUrl:"https://example.org/scholarship",startsAt:"2026-01-01T00:00:00.000Z",endsAt:"2099-01-01T00:00:00.000Z",notes:"owner private note"})
  });
  assert.equal(createdFull.status,201,await createdFull.clone().text());
  const second = (await createdFull.json()).sponsorship;
  const activate = await fetch(base+"/api/admin/monetization/sponsorships/"+second.id,{method:"PATCH",headers:headers(),body:JSON.stringify({status:"active"})});
  assert.equal(activate.status,200);
  const delivered = await (await fetch(base+"/api/sponsorships/placements/scholarships_info")).json();
  assert.equal(delivered.campaigns.length,1);
  assert.equal(delivered.campaigns[0].label,"Sponsored");
  assert.equal(delivered.campaigns[0].text,"Explore this scholarship information.");
  assert.equal(delivered.campaigns[0].sponsorName,"Learning Partner","public placements identify the sponsor beside the Sponsored label");
  assert.equal(Object.hasOwn(delivered.campaigns[0],"notes"),false);
  assert.equal((await fetch(base+"/api/sponsorships/placements/document_vault")).status,404);
  const pause = await fetch(base+"/api/admin/monetization/sponsorships/"+second.id,{method:"PATCH",headers:headers(),body:JSON.stringify({status:"paused"})});
  assert.equal(pause.status,200);
  const pausedFeed = await (await fetch(base+"/api/sponsorships/placements/scholarships_info")).json();
  assert.equal(pausedFeed.campaigns.length,0,"paused campaigns stop appearing");
  const sponsorships = await (await fetch(base + "/api/admin/monetization/sponsorships",{headers:headers()})).json();
  assert.equal(sponsorships.sponsorships.length,2);
});
