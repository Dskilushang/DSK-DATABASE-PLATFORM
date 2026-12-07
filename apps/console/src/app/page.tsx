const capabilities = [
  ["PostgreSQL projects", "Provision isolated database projects with controlled lifecycle operations."],
  ["Identity and access", "Manage users, organizations, roles and server-enforced permissions."],
  ["APIs and realtime", "Expose governed APIs and stream authorized database changes."],
  ["Storage and functions", "Add object storage, signed access and background execution."],
  ["Backups and observability", "Operate with recovery plans, audit trails, metrics and alerts."],
];

export default function HomePage() {
  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">D</span> DSK DATABASE PLATFORM</div>
        <span className="status">FOUNDATION BUILD</span>
      </header>
      <section className="hero">
        <p className="eyebrow">DATABASE INFRASTRUCTURE, UNDER YOUR CONTROL</p>
        <h1>One platform.<br /><span>Reliable data services.</span></h1>
        <p className="intro">A modular platform for database projects, secure APIs, identity, realtime data and cloud operations.</p>
        <div className="notice"><strong>Development status</strong><br />This is the initial product foundation. Database provisioning, authentication and customer data services are not enabled yet.</div>
      </section>
      <section className="grid" aria-label="Platform capabilities">
        {capabilities.map(([title, description], index) => (
          <article className="capability" key={title}>
            <span className="number">0{index + 1}</span>
            <h2>{title}</h2>
            <p>{description}</p>
            <span className="planned">PLANNED MODULE</span>
          </article>
        ))}
      </section>
      <footer>DSK Database Platform · Built with security and operational correctness as core requirements.</footer>
    </main>
  );
}
