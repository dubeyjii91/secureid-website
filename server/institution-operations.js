import crypto from "node:crypto";

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const clean = (value, max = 200) => String(value ?? "").trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ success: false, message });

export function registerInstitutionOperations({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, encryptValue, decryptValue }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS institution_department_assignments (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      staff_id TEXT REFERENCES institution_staff(id) ON DELETE SET NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      department TEXT NOT NULL, title TEXT NOT NULL, responsibilities TEXT NOT NULL,
      permissions_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(institution_id,user_id,department)
    );
    CREATE INDEX IF NOT EXISTS idx_inst_dept_assignments ON institution_department_assignments(institution_id,status,department);
    CREATE TABLE IF NOT EXISTS institution_work_items (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      department TEXT NOT NULL, title TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
      assigned_to TEXT NOT NULL REFERENCES users(id), created_by TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','in_progress','completed','approved','returned','cancelled')),
      due_at TEXT, review_note TEXT, reviewed_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_inst_work_items ON institution_work_items(institution_id,status,created_at DESC);
    CREATE TABLE IF NOT EXISTS institution_integrations (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      name TEXT NOT NULL, provider TEXT NOT NULL CHECK(provider IN ('sis','erp','csv')),
      base_url TEXT, auth_mode TEXT NOT NULL CHECK(auth_mode IN ('oauth2','signed_webhook','manual_csv')),
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','configured','paused')),
      field_map_json TEXT NOT NULL DEFAULT '{}', webhook_secret_encrypted TEXT,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(institution_id,name)
    );
    CREATE TABLE IF NOT EXISTS institution_setup (
      institution_id TEXT PRIMARY KEY REFERENCES institutions(id) ON DELETE CASCADE,
      institution_type TEXT NOT NULL DEFAULT 'college',
      departments_json TEXT NOT NULL DEFAULT '[]',
      programs_json TEXT NOT NULL DEFAULT '[]',
      campuses_json TEXT NOT NULL DEFAULT '[]',
      academic_year TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      setup_complete INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT REFERENCES users(id),
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS institution_pending_imports (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('students','staff')),
      email TEXT NOT NULL, row_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','claimed','cancelled')),
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
      claimed_by TEXT REFERENCES users(id), claimed_at TEXT,
      UNIQUE(institution_id,kind,email)
    );
    CREATE INDEX IF NOT EXISTS idx_institution_pending_imports
      ON institution_pending_imports(institution_id,status,kind);
  `);
  const integrationColumns = database.prepare("PRAGMA table_info(institution_integrations)").all().map(row=>row.name);
  if (!integrationColumns.includes("webhook_secret_encrypted")) database.exec("ALTER TABLE institution_integrations ADD COLUMN webhook_secret_encrypted TEXT");
  database.exec(`CREATE TABLE IF NOT EXISTS institution_integration_events (integration_id TEXT NOT NULL REFERENCES institution_integrations(id) ON DELETE CASCADE,event_id TEXT NOT NULL,received_at TEXT NOT NULL,PRIMARY KEY(integration_id,event_id))`);
  const membership = (req, res, institutionId, roles) => {
    const row = getInstitutionMembership(req.user.id, institutionId);
    if (!row || row.status !== "active" || (roles && !roles.includes(row.role))) {
      fail(res, 403, "An active institution membership with the required role is needed.");
      return null;
    }
    return row;
  };
  const active = (req, res, institutionId) => membership(req, res, institutionId, ["institution_admin","reviewer","read_only","student"]);
  const admin = (req, res, institutionId) => membership(req, res, institutionId, ["institution_admin"]);
  const can = (institutionId, userId, permission, department) => {
    const rows = database.prepare("SELECT department,permissions_json FROM institution_department_assignments WHERE institution_id=? AND user_id=? AND status='active'").all(institutionId,userId);
    return rows.some(row => (!department || row.department.toLowerCase() === department.toLowerCase()) && JSON.parse(row.permissions_json || "[]").includes(permission));
  };
  app.get("/api/institutions/:institutionId/setup", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=clean(req.params.institutionId,128),m=membership(req,res,institutionId,["institution_admin","reviewer","read_only"]);
      if(!m)return;
      const row=database.prepare("SELECT institution_type AS institutionType,departments_json AS departments,programs_json AS programs,campuses_json AS campuses,academic_year AS academicYear,timezone,setup_complete AS setupComplete,updated_at AS updatedAt FROM institution_setup WHERE institution_id=?").get(institutionId);
      const parse=value=>{try{return JSON.parse(value||"[]")}catch{return []}};
      res.json({success:true,setup:row?{...row,departments:parse(row.departments),programs:parse(row.programs),campuses:parse(row.campuses),setupComplete:Boolean(row.setupComplete)}:{institutionType:"college",departments:[],programs:[],campuses:[],academicYear:"",timezone:"Asia/Kolkata",setupComplete:false}});
    }catch(error){next(error);}
  });
  app.put("/api/institutions/:institutionId/setup",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!admin(req,res,institutionId))return;
      const institutionType=["school","college","university","institute"].includes(clean(req.body?.institutionType,20))?clean(req.body.institutionType,20):"college";
      const list=(value,max)=>Array.isArray(value)?[...new Set(value.map(x=>clean(x,100)).filter(Boolean))].slice(0,max):[];
      const departments=list(req.body?.departments,100),programs=list(req.body?.programs,300),campuses=list(req.body?.campuses,30);
      const academicYear=clean(req.body?.academicYear,24),timezone=clean(req.body?.timezone,80)||"Asia/Kolkata";
      if(!departments.length||!programs.length||!academicYear)return fail(res,400,"Add at least one department, one program/class and the current academic year.");
      const ts=now();
      database.prepare("INSERT INTO institution_setup(institution_id,institution_type,departments_json,programs_json,campuses_json,academic_year,timezone,setup_complete,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?) ON CONFLICT(institution_id) DO UPDATE SET institution_type=excluded.institution_type,departments_json=excluded.departments_json,programs_json=excluded.programs_json,campuses_json=excluded.campuses_json,academic_year=excluded.academic_year,timezone=excluded.timezone,setup_complete=1,updated_by=excluded.updated_by,updated_at=excluded.updated_at")
        .run(institutionId,institutionType,JSON.stringify(departments),JSON.stringify(programs),JSON.stringify(campuses),academicYear,timezone,req.user.id,ts);
      res.json({success:true,setupComplete:true,updatedAt:ts});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/claim-import",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128),email=clean(req.user.email,254).toLowerCase();
      const pending=database.prepare("SELECT * FROM institution_pending_imports WHERE institution_id=? AND lower(email)=? AND status='pending' ORDER BY created_at ASC").all(institutionId,email);
      if(!pending.length)return res.json({success:true,claimed:0});
      let claimed=0;
      const apply=database.transaction(()=>{
        for(const item of pending){
          const row=JSON.parse(item.row_json),existing=database.prepare("SELECT id,role FROM institution_memberships WHERE institution_id=? AND user_id=?").get(institutionId,req.user.id);
          const desired=item.kind==="students"?"student":"reviewer";
          if(existing&&existing.role!==desired)continue;
          const ts=now();
          const membershipId=existing?.id||id();
          if(!existing)database.prepare("INSERT INTO institution_memberships(id,institution_id,user_id,role,status,created_at,updated_at) VALUES(?,?,?,?,'active',?,?)").run(membershipId,institutionId,req.user.id,desired,ts,ts);
          if(item.kind==="staff")database.prepare("INSERT OR IGNORE INTO institution_staff_access(membership_id,granted_by,created_at) VALUES(?,?,?)").run(membershipId,item.created_by,ts);
          if(item.kind==="students"){
            database.prepare("INSERT INTO institution_student_profiles(institution_id,user_id,student_number,department,program,academic_year,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'active',?,?) ON CONFLICT(institution_id,user_id) DO UPDATE SET student_number=excluded.student_number,department=excluded.department,program=excluded.program,academic_year=excluded.academic_year,status='active',updated_at=excluded.updated_at")
              .run(institutionId,req.user.id,clean(row.studentNumber,80)||null,clean(row.department,100)||null,clean(row.program||row.class,100)||null,clean(row.academicYear,32)||null,ts,ts);
          }else{
            const existingStaff=database.prepare("SELECT id FROM institution_staff WHERE institution_id=? AND lower(COALESCE(email,''))=?").get(institutionId,email);
            if(!existingStaff)database.prepare("INSERT INTO institution_staff(id,institution_id,full_name,email,employee_code,department,designation,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'active',?,?,?)").run(id(),institutionId,clean(row.fullName||row.name,160)||email,email,clean(row.employeeCode,80)||null,clean(row.department,100)||null,clean(row.designation,100)||null,item.created_by,ts,ts);
          }
          database.prepare("UPDATE institution_pending_imports SET status='claimed',claimed_by=?,claimed_at=? WHERE id=?").run(req.user.id,ts,item.id);
          claimed++;
        }
      });
      apply();
      res.json({success:true,claimed});
    }catch(error){next(error);}
  });
  app.get("/api/institutions/:institutionId/operations", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=clean(req.params.institutionId,128), m=active(req,res,institutionId); if(!m)return;
      const isAdmin=m.role==="institution_admin";
      const assignments=database.prepare("SELECT a.id,a.user_id AS userId,u.email,a.department,a.title,a.responsibilities,a.permissions_json AS permissionsJson,a.status,a.updated_at AS updatedAt FROM institution_department_assignments a JOIN users u ON u.id=a.user_id WHERE a.institution_id=? AND a.status='active' ORDER BY a.department,u.email").all(institutionId);
      const tasks=database.prepare("SELECT w.id,w.department,w.title,w.details,w.assigned_to AS assignedTo,assignee.email AS assigneeEmail,w.created_by AS createdBy,creator.email AS creatorEmail,w.status,w.due_at AS dueAt,w.review_note AS reviewNote,w.created_at AS createdAt,w.updated_at AS updatedAt FROM institution_work_items w JOIN users assignee ON assignee.id=w.assigned_to JOIN users creator ON creator.id=w.created_by WHERE w.institution_id=? AND (?=1 OR w.assigned_to=? OR EXISTS (SELECT 1 FROM institution_department_assignments a WHERE a.institution_id=w.institution_id AND a.user_id=? AND a.department=w.department AND a.status='active')) ORDER BY CASE w.status WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END,w.created_at DESC LIMIT 300").all(institutionId,isAdmin?1:0,req.user.id,req.user.id);
      const integrations=isAdmin?database.prepare("SELECT id,name,provider,base_url AS baseUrl,auth_mode AS authMode,status,field_map_json AS fieldMapJson,(webhook_secret_encrypted IS NOT NULL) AS webhookSecretConfigured,updated_at AS updatedAt FROM institution_integrations WHERE institution_id=? ORDER BY name").all(institutionId):[];
      const staff=database.prepare("SELECT id,full_name AS fullName,email,department,designation,status FROM institution_staff WHERE institution_id=? AND status='active' ORDER BY department,full_name").all(institutionId);
      res.setHeader("Cache-Control","private, no-store");
      const visibleTasks=tasks.map(item=>({...item,canApprove:isAdmin||can(institutionId,req.user.id,"tasks.approve",item.department)}));
      res.json({success:true,role:m.role,currentUserId:req.user.id,assignments:isAdmin?assignments:assignments.filter(row=>row.userId===req.user.id),tasks:visibleTasks,integrations,staff});
    } catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/department-assignments",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try {
      const institutionId=clean(req.params.institutionId,128); if(!admin(req,res,institutionId))return;
      const userEmail=clean(req.body?.email,254).toLowerCase(),department=clean(req.body?.department,100),title=clean(req.body?.title,100),responsibilities=clean(req.body?.responsibilities,800);
      const allowed=["tasks.assign","tasks.approve"];
      const permissions=Array.isArray(req.body?.permissions)?[...new Set(req.body.permissions.filter(x=>allowed.includes(x)))]:[];
      if(!userEmail.includes("@")||!department||!title||!responsibilities||!permissions.length)return fail(res,400,"Choose an existing member account, department, title, responsibilities, and at least one permission.");
      const target=database.prepare("SELECT u.id,m.role FROM users u JOIN institution_memberships m ON m.user_id=u.id WHERE lower(u.email)=? AND m.institution_id=? AND m.status='active'").get(userEmail,institutionId);
      if(!target||!["reviewer","read_only"].includes(target.role))return fail(res,409,"Provision this existing account as an institution reviewer or read-only member before assigning department access.");
      const staff=database.prepare("SELECT id FROM institution_staff WHERE institution_id=? AND lower(COALESCE(email,''))=? AND status='active'").get(institutionId,userEmail);
      const ts=now(),assignmentId=id();
      database.prepare("INSERT INTO institution_department_assignments(id,institution_id,staff_id,user_id,department,title,responsibilities,permissions_json,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?, 'active',?,?,?) ON CONFLICT(institution_id,user_id,department) DO UPDATE SET staff_id=excluded.staff_id,title=excluded.title,responsibilities=excluded.responsibilities,permissions_json=excluded.permissions_json,status='active',updated_at=excluded.updated_at")
        .run(assignmentId,institutionId,staff?.id||null,target.id,department,title,responsibilities,JSON.stringify(permissions),req.user.id,ts,ts);
      const saved=database.prepare("SELECT id FROM institution_department_assignments WHERE institution_id=? AND user_id=? AND department=?").get(institutionId,target.id,department);
      res.status(201).json({success:true,assignmentId:saved.id});
    } catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/work-items",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try {
      const institutionId=clean(req.params.institutionId,128),m=active(req,res,institutionId);if(!m)return;
      const department=clean(req.body?.department,100),title=clean(req.body?.title,140),details=clean(req.body?.details,1500),assignedTo=clean(req.body?.assignedTo,128),dueAt=clean(req.body?.dueAt,40);
      if(!department||!title||!assignedTo)return fail(res,400,"Department, task title, and an assigned staff account are required.");
      if(m.role!=="institution_admin"&&!can(institutionId,req.user.id,"tasks.assign",department))return fail(res,403,"Your department assignment does not allow task assignment.");
      const assigned=database.prepare("SELECT id FROM institution_department_assignments WHERE institution_id=? AND user_id=? AND department=? AND status='active'").get(institutionId,assignedTo,department);
      if(!assigned)return fail(res,409,"The assignee needs an active assignment in this department.");
      const itemId=id(),ts=now();
      database.prepare("INSERT INTO institution_work_items(id,institution_id,department,title,details,assigned_to,created_by,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(itemId,institutionId,department,title,details,assignedTo,req.user.id,dueAt||null,ts,ts);
      res.status(201).json({success:true,id:itemId});
    } catch(error){next(error);}
  });
  app.patch("/api/institutions/:institutionId/work-items/:workId",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try {
      const institutionId=clean(req.params.institutionId,128),m=active(req,res,institutionId);if(!m)return;
      const item=database.prepare("SELECT id,department,assigned_to AS assignedTo,status FROM institution_work_items WHERE id=? AND institution_id=?").get(clean(req.params.workId,128),institutionId);
      if(!item)return fail(res,404,"Work item was not found.");
      const status=clean(req.body?.status,30),note=clean(req.body?.reviewNote,800);
      if(status==="in_progress"||status==="completed"){
        if(item.assignedTo!==req.user.id)return fail(res,403,"Only the assigned staff member can update task progress.");
        if(!["pending","in_progress","returned"].includes(item.status))return fail(res,409,"This task is no longer open.");
      }else if(status==="approved"||status==="returned"){
        if(m.role!=="institution_admin"&&!can(institutionId,req.user.id,"tasks.approve",item.department))return fail(res,403,"Department approval permission is required.");
        if(item.status!=="completed")return fail(res,409,"Only completed tasks can be approved or returned.");
        if(note.length<4)return fail(res,400,"Add a short review note.");
      }else return fail(res,400,"Choose an allowed task status.");
      const ts=now();
      database.prepare("UPDATE institution_work_items SET status=?,review_note=?,reviewed_by=?,updated_at=? WHERE id=? AND institution_id=?").run(status,note||null,["approved","returned"].includes(status)?req.user.id:null,ts,item.id,institutionId);
      res.json({success:true});
    } catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/bulk-import",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try {
      const institutionId=clean(req.params.institutionId,128);if(!admin(req,res,institutionId))return;
      const kind=clean(req.body?.kind,20),rows=Array.isArray(req.body?.rows)?req.body.rows:[];
      if(!["students","staff"].includes(kind)||!rows.length||rows.length>500)return fail(res,400,"Import each batch with 1–500 rows; the web importer supports up to 5,000 rows per file.");
      let imported=0,pending=0,skipped=0;const errors=[];
      const apply=database.transaction(()=>{
        for(const [index,row] of rows.entries()){
          const email=clean(row?.email,254).toLowerCase(),name=clean(row?.fullName||row?.name,160);
          if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){skipped++;errors.push({row:index+1,message:"Valid email is required."});continue;}
          if(kind==="staff"&&name.length<2){skipped++;errors.push({row:index+1,message:"Staff name is required."});continue;}
          const user=database.prepare("SELECT id FROM users WHERE lower(email)=?").get(email);
          if(!user){
            database.prepare("INSERT INTO institution_pending_imports(id,institution_id,kind,email,row_json,status,created_by,created_at) VALUES(?,?,?,?,?,'pending',?,?) ON CONFLICT(institution_id,kind,email) DO UPDATE SET row_json=excluded.row_json,status='pending',created_by=excluded.created_by,created_at=excluded.created_at")
              .run(id(),institutionId,kind,email,JSON.stringify(row),req.user.id,now());
            pending++;continue;
          }
          const ts=now(),existing=database.prepare("SELECT id,role FROM institution_memberships WHERE institution_id=? AND user_id=?").get(institutionId,user.id),desired=kind==="students"?"student":"reviewer";
          if(existing&&existing.role!==desired){skipped++;errors.push({row:index+1,message:"Account already has another institution role."});continue;}
          const membershipId=existing?.id||id();
          if(!existing)database.prepare("INSERT INTO institution_memberships(id,institution_id,user_id,role,status,created_at,updated_at) VALUES(?,?,?,?,'active',?,?)").run(membershipId,institutionId,user.id,desired,ts,ts);
          if(kind==="staff")database.prepare("INSERT OR IGNORE INTO institution_staff_access(membership_id,granted_by,created_at) VALUES(?,?,?)").run(membershipId,req.user.id,ts);
          if(kind==="students"){
            database.prepare("INSERT INTO institution_student_profiles(institution_id,user_id,student_number,department,program,academic_year,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'active',?,?) ON CONFLICT(institution_id,user_id) DO UPDATE SET student_number=excluded.student_number,department=excluded.department,program=excluded.program,academic_year=excluded.academic_year,status='active',updated_at=excluded.updated_at")
              .run(institutionId,user.id,clean(row.studentNumber,80)||null,clean(row.department,100)||null,clean(row.program||row.class,100)||null,clean(row.academicYear,32)||null,ts,ts);
          }else{
            const existingStaff=database.prepare("SELECT id FROM institution_staff WHERE institution_id=? AND lower(COALESCE(email,''))=?").get(institutionId,email);
            if(existingStaff)database.prepare("UPDATE institution_staff SET full_name=?,employee_code=?,department=?,designation=?,status='active',updated_at=? WHERE id=?").run(name,clean(row.employeeCode,80)||null,clean(row.department,100)||null,clean(row.designation,100)||null,ts,existingStaff.id);
            else database.prepare("INSERT INTO institution_staff(id,institution_id,full_name,email,employee_code,department,designation,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'active',?,?,?)").run(id(),institutionId,name,email,clean(row.employeeCode,80)||null,clean(row.department,100)||null,clean(row.designation,100)||null,req.user.id,ts,ts);
          }
          imported++;
        }
      });
      apply();
      res.status(200).json({success:true,imported,pending,skipped,errors});
    }catch(error){next(error);}
  });
  app.put("/api/institutions/:institutionId/integrations/:integrationId",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try {
      const institutionId=clean(req.params.institutionId,128);if(!admin(req,res,institutionId))return;
      const integrationId=clean(req.params.integrationId,128),name=clean(req.body?.name,100),provider=clean(req.body?.provider,20),authMode=clean(req.body?.authMode,30),baseUrl=clean(req.body?.baseUrl,500);
      if(!name||!["sis","erp","csv"].includes(provider)||!["oauth2","signed_webhook","manual_csv"].includes(authMode))return fail(res,400,"Name, a supported provider, and an authentication mode are required.");
      if(baseUrl){try{const url=new URL(baseUrl);if(url.protocol!=="https:")return fail(res,400,"Integration endpoints must use HTTPS.");}catch{return fail(res,400,"Enter a valid HTTPS integration endpoint.");}}
      const fieldMap=typeof req.body?.fieldMap==="object"&&req.body.fieldMap&&!Array.isArray(req.body.fieldMap)?req.body.fieldMap:{};
      const safeMap={};for(const [key,value] of Object.entries(fieldMap).slice(0,40)){const a=clean(key,60),b=clean(value,100);if(a&&b)safeMap[a]=b;}
      const webhookSecret=clean(req.body?.webhookSecret,256);
      if(authMode==="signed_webhook"&&integrationId==="new"&&webhookSecret.length<32)return fail(res,400,"Set a webhook signing secret of at least 32 characters.");
      const ts=now(),idValue=integrationId||id(),encryptedSecret=webhookSecret&&encryptValue?JSON.stringify(encryptValue(webhookSecret)):null;
      if(integrationId==="new")database.prepare("INSERT INTO institution_integrations(id,institution_id,name,provider,base_url,auth_mode,status,field_map_json,webhook_secret_encrypted,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?, 'configured',?,?,?,?,?)").run(idValue,institutionId,name,provider,baseUrl||null,authMode,JSON.stringify(safeMap),encryptedSecret,req.user.id,ts,ts);
      else {
        const changed=database.prepare("UPDATE institution_integrations SET name=?,provider=?,base_url=?,auth_mode=?,status='configured',field_map_json=?,webhook_secret_encrypted=COALESCE(?,webhook_secret_encrypted),updated_at=? WHERE id=? AND institution_id=?").run(name,provider,baseUrl||null,authMode,JSON.stringify(safeMap),encryptedSecret,ts,integrationId,institutionId);
        if(!changed.changes)return fail(res,404,"Integration setup was not found.");
      }
      res.json({success:true,id:idValue,webhookSecretConfigured:Boolean(encryptedSecret)||Boolean(database.prepare("SELECT webhook_secret_encrypted FROM institution_integrations WHERE id=?").get(idValue)?.webhook_secret_encrypted)});
    }catch(error){next(error);}
  });
  app.post("/api/integration-webhooks/:integrationId", (req,res,next)=>{
    try{
      const integrationId=clean(req.params.integrationId,128),integration=database.prepare("SELECT id,institution_id AS institutionId,created_by AS createdBy,auth_mode AS authMode,status,field_map_json AS fieldMapJson,webhook_secret_encrypted AS secret FROM institution_integrations WHERE id=?").get(integrationId);
      if(!integration||integration.status!=="configured"||integration.authMode!=="signed_webhook"||!integration.secret)return fail(res,404,"Configured signed-webhook integration was not found.");
      const timestamp=String(req.get("x-secureid-timestamp")||""),signature=String(req.get("x-secureid-signature")||"").replace(/^sha256=/i,""),eventId=clean(req.get("x-secureid-event-id"),120);
      const seconds=Number(timestamp);
      if(!Number.isInteger(seconds)||Math.abs(Date.now()/1000-seconds)>300||!/^[a-f0-9]{64}$/i.test(signature)||!eventId)return fail(res,401,"Webhook signature, timestamp or event ID is invalid.");
      const secret=decryptValue(JSON.parse(integration.secret));
      const expected=crypto.createHmac("sha256",secret).update(timestamp+".").update(req.rawBody||Buffer.from("")).digest();
      const supplied=Buffer.from(signature,"hex");
      if(supplied.length!==expected.length||!crypto.timingSafeEqual(supplied,expected))return fail(res,401,"Webhook signature verification failed.");
      const seen=database.prepare("SELECT 1 FROM institution_integration_events WHERE integration_id=? AND event_id=?").get(integrationId,eventId);
      if(seen)return res.json({success:true,duplicate:true,imported:0,pending:0,skipped:0});
      const payload=req.body||{},kind=clean(payload.kind,20),records=Array.isArray(payload.records)?payload.records:[];
      if(!["students","staff"].includes(kind)||!records.length||records.length>500)return fail(res,400,"Webhook must contain 1–500 student or staff records.");
      let imported=0,pending=0,skipped=0;const errors=[];
      const fieldMap=JSON.parse(integration.fieldMapJson||"{}");
      const mapRow=record=>{const value=key=>record[fieldMap[key]||key];return {email:value("email"),fullName:value("fullName")||value("name"),studentNumber:value("studentNumber"),department:value("department"),program:value("program")||value("class"),academicYear:value("academicYear"),employeeCode:value("employeeCode"),designation:value("designation")};};
      const apply=database.transaction(()=>{
        for(const [index,raw] of records.entries()){
          const row=mapRow(raw||{}),email=clean(row.email,254).toLowerCase(),name=clean(row.fullName,160);
          if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||(kind==="staff"&&name.length<2)){skipped++;errors.push({row:index+1,message:"Record requires a valid email and, for staff, a full name."});continue;}
          const user=database.prepare("SELECT id FROM users WHERE lower(email)=?").get(email);
          if(!user){database.prepare("INSERT INTO institution_pending_imports(id,institution_id,kind,email,row_json,status,created_by,created_at) VALUES(?,?,?,?,?,'pending',?,?) ON CONFLICT(institution_id,kind,email) DO UPDATE SET row_json=excluded.row_json,status='pending',created_by=excluded.created_by,created_at=excluded.created_at").run(id(),integration.institutionId,kind,email,JSON.stringify(row),integration.createdBy,now());pending++;continue;}
          const ts=now(),existing=database.prepare("SELECT role FROM institution_memberships WHERE institution_id=? AND user_id=?").get(integration.institutionId,user.id),role=kind==="students"?"student":"reviewer";
          if(existing&&existing.role!==role){skipped++;continue;}
          const membershipId=existing?.id||id();
          if(!existing)database.prepare("INSERT INTO institution_memberships(id,institution_id,user_id,role,status,created_at,updated_at) VALUES(?,?,?,?,'active',?,?)").run(membershipId,integration.institutionId,user.id,role,ts,ts);
          if(kind==="staff")database.prepare("INSERT OR IGNORE INTO institution_staff_access(membership_id,granted_by,created_at) VALUES(?,?,?)").run(membershipId,integration.createdBy,ts);
          if(kind==="students")database.prepare("INSERT INTO institution_student_profiles(institution_id,user_id,student_number,department,program,academic_year,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'active',?,?) ON CONFLICT(institution_id,user_id) DO UPDATE SET student_number=excluded.student_number,department=excluded.department,program=excluded.program,academic_year=excluded.academic_year,status='active',updated_at=excluded.updated_at").run(integration.institutionId,user.id,clean(row.studentNumber,80)||null,clean(row.department,100)||null,clean(row.program,100)||null,clean(row.academicYear,32)||null,ts,ts);
          else {const staff=database.prepare("SELECT id FROM institution_staff WHERE institution_id=? AND lower(COALESCE(email,''))=?").get(integration.institutionId,email);if(staff)database.prepare("UPDATE institution_staff SET full_name=?,department=?,designation=?,status='active',updated_at=? WHERE id=?").run(name,clean(row.department,100)||null,clean(row.designation,100)||null,ts,staff.id);else database.prepare("INSERT INTO institution_staff(id,institution_id,full_name,email,employee_code,department,designation,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'active',?,?,?)").run(id(),integration.institutionId,name,email,clean(row.employeeCode,80)||null,clean(row.department,100)||null,clean(row.designation,100)||null,integration.institutionId,ts,ts);}
          imported++;
        }
        database.prepare("INSERT INTO institution_integration_events(integration_id,event_id,received_at) VALUES(?,?,?)").run(integrationId,eventId,now());
      });
      apply();
      res.json({success:true,imported,pending,skipped,errors});
    }catch(error){next(error);}
  });
  app.patch("/api/institutions/:institutionId/integrations/:integrationId/status",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128);if(!admin(req,res,institutionId))return;
      const status=clean(req.body?.status,20);if(!["paused","configured"].includes(status))return fail(res,400,"Choose configured or paused.");
      const changed=database.prepare("UPDATE institution_integrations SET status=?,updated_at=? WHERE id=? AND institution_id=?").run(status,now(),clean(req.params.integrationId,128),institutionId);
      if(!changed.changes)return fail(res,404,"Integration setup was not found.");res.json({success:true});
    }catch(error){next(error);}
  });
}