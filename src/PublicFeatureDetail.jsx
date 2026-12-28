import React from "react";

const audienceByGroup = {
  personal: "Individuals and students",
  institution: "Authorised school and college teams",
  platform: "SecureID account holders and platform owners",
};

export default function PublicFeatureDetail({ feature, group, onBack, onLogin, onRegister }) {
  const [name, description, availability, access] = feature;
  const icon = {
    personal: "🪪", institution: "🏫", platform: "🔐",
  }[group.id] || "✦";
  return (
    <div className="publicHome publicFeatureDetailPage">
      <header className="publicHeader">
        <a className="publicBrand" href="/" onClick={(event) => { event.preventDefault(); onBack(); }} aria-label="SecureID home"><span className="publicBrandMark">S</span><span><strong>SecureID</strong><small>Identity & document platform</small></span></a>
        <nav className="publicNav" aria-label="Feature navigation"><button type="button" className="publicNavLogin" onClick={onBack}>← All features</button><button type="button" className="publicNavRegister" onClick={onRegister}>Create account</button></nav>
      </header>
      <main className="publicFeatureDetailMain">
        <button type="button" className="publicFeatureBack" onClick={onBack}>← Back to SecureID</button>
        <section className="publicFeatureDetailHero">
          <div className="publicFeatureDetailCopy"><span className="publicEyebrow">{group.eyebrow}</span><h1>{name}</h1><p>{description}</p><div className="publicFeatureDetailActions"><button type="button" className="publicPrimary" onClick={onLogin}>Sign in to access →</button><button type="button" className="publicSecondaryButton" onClick={onRegister}>Create an account</button></div></div>
          <div className="publicFeatureDetailVisual" aria-hidden="true"><span>{icon}</span><small>SECUREID WORKSPACE</small><strong>{group.title}</strong></div>
        </section>
        <section className="publicFeatureDetailFacts" aria-label="Feature information">
          <article><span>DESIGNED FOR</span><strong>{audienceByGroup[group.id] || "SecureID users"}</strong></article>
          <article><span>AVAILABLE ON</span><strong>{availability}</strong></article>
          <article><span>ACCESS REQUIREMENT</span><strong>{access}</strong></article>
        </section>
        <section className="publicFeatureDetailBody">
          <div><span className="publicEyebrow">FEATURE OVERVIEW</span><h2>What this workspace is for</h2><p>{description} SecureID keeps access tied to the account, role, membership and permissions required for this workflow.</p></div>
          <div className="publicFeatureDetailSteps"><article><b>01</b><div><strong>Sign in to your SecureID account</strong><p>Use your account to open the relevant personal or institution workspace.</p></div></article><article><b>02</b><div><strong>Open the feature you are authorised to use</strong><p>Available actions depend on the access requirement shown above and the permissions assigned to your account.</p></div></article><article><b>03</b><div><strong>Review before sharing or submitting</strong><p>Where a workflow involves personal information or records, review the details and use the available consent and confirmation steps.</p></div></article></div>
        </section>
        <aside className="publicFeatureDetailNote"><strong>Availability note</strong><p>This page explains the feature and its access conditions. Exact actions may vary by account role, institution configuration and supported device. SecureID does not replace government verification or official institutional decisions.</p></aside>
        <section className="publicFeatureDetailCta"><div><span className="publicEyebrow">CONTINUE WITH SECUREID</span><h2>Ready to use {name}?</h2><p>Sign in to continue to your authorised workspace.</p></div><button type="button" className="publicPrimary" onClick={onLogin}>Sign in securely →</button></section>
      </main>
      <footer className="publicFooter"><a className="publicBrand" href="/" onClick={(event) => { event.preventDefault(); onBack(); }}><span className="publicBrandMark">S</span><span><strong>SecureID</strong><small>Identity & document platform</small></span></a><p>Explore openly. Use securely. Share selectively.</p><div><button type="button" onClick={onBack}>All features</button><button type="button" onClick={onLogin}>Sign in</button></div></footer>
    </div>
  );
}
