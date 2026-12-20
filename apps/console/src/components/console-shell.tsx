"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { StatusBadge } from "./ui";
import { useWorkspace } from "./workspace-provider";

const navigation: {
  group: string;
  items: { href: string; label: string; icon: IconName }[];
}[] = [
  {
    group: "Workspace",
    items: [
      { href: "/", label: "Overview", icon: "grid" },
      { href: "/projects", label: "Projects", icon: "layers" },
    ],
  },
  {
    group: "Data",
    items: [
      { href: "/database", label: "Database explorer", icon: "database" },
      { href: "/sql", label: "SQL editor", icon: "terminal" },
      { href: "/storage", label: "Storage", icon: "harddrive" },
    ],
  },
  {
    group: "Platform",
    items: [
      { href: "/auth", label: "Authentication", icon: "shield" },
      { href: "/realtime", label: "Realtime", icon: "radio" },
      { href: "/functions", label: "Functions", icon: "code" },
      { href: "/settings", label: "Settings", icon: "settings" },
      { href: "/monitoring", label: "Monitoring", icon: "activity" },
    ],
  },
];

const titles: Record<string, string> = {
  "/": "Overview",
  "/projects": "Projects",
  "/database": "Database explorer",
  "/sql": "SQL editor",
  "/storage": "Storage",
  "/auth": "Authentication",
  "/realtime": "Realtime",
  "/functions": "Functions",
  "/settings": "Settings",
  "/monitoring": "Monitoring",
};

function activePath(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function ApiState({ compact = false }: { compact?: boolean }) {
  const { apiStatus } = useWorkspace();
  const label = apiStatus === "checking" ? "Checking API" : apiStatus === "online" ? "API online" : "API unavailable";
  const tone = apiStatus === "online" ? "success" : apiStatus === "checking" ? "warning" : "danger";
  return (
    <StatusBadge tone={tone}>
      {compact ? (apiStatus === "online" ? "Live" : apiStatus === "checking" ? "Checking" : "Offline") : label}
    </StatusBadge>
  );
}

function ProjectSwitcher() {
  const { projects, selectedProject, setSelectedProject } = useWorkspace();
  return (
    <label className="project-switcher" aria-label="Select project">
      <span className="project-switcher-icon"><Icon name="layers" size={15} /></span>
      <select
        value={selectedProject?.id ?? ""}
        disabled={projects.length === 0}
        onChange={(event) =>
          setSelectedProject(projects.find((project) => project.id === event.target.value) ?? null)
        }
      >
        <option value="">{projects.length ? "Select a project" : "No project selected"}</option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>{project.name}</option>
        ))}
      </select>
      <Icon name="arrowDown" size={14} />
    </label>
  );
}

export function ConsoleShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { session } = useWorkspace();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const title = pathname.includes("/members") ? "Organization members" : titles[pathname] ?? "Project";

  useEffect(() => setMobileNavOpen(false), [pathname]);

  return (
    <div className="console-shell">
      {mobileNavOpen ? (
        <button
          className="mobile-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <Link className="brand" href="/" aria-label="DSK Database Platform overview">
          <span className="brand-mark">D</span>
          <span className="brand-copy">
            <strong>DSK</strong>
            <small>DATABASE PLATFORM</small>
          </span>
        </Link>

        <div className="workspace-card">
          <span className="workspace-avatar">D</span>
          <span className="workspace-meta"><strong>Workspace</strong><small>Developer console</small></span>
          <Icon name="arrowDown" size={14} />
        </div>

        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map((section) => (
            <div className="nav-section" key={section.group}>
              <span className="nav-section-label">{section.group}</span>
              {section.items.map((item) => {
                const active = activePath(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`nav-link ${active ? "nav-link-active" : ""}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileNavOpen(false)}
                  >
                    <Icon name={item.icon} size={17} />
                    <span>{item.label}</span>
                    {item.href === "/sql" ? <span className="nav-soon">PREVIEW</span> : null}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-connection"><ApiState compact /></div>
          <Link className="sidebar-account" href="/auth">
            <span className="account-avatar">{session?.user.email.slice(0, 1).toUpperCase() ?? "?"}</span>
            <span className="account-copy"><strong>{session?.user.email ?? "Sign in to DSK"}</strong><small>{session ? "Native DSK session" : "No active session"}</small></span>
            <Icon name="arrowRight" size={15} />
          </Link>
          <span className="sidebar-version">DSK PLATFORM <span>·</span> 0.1.0</span>
        </div>
      </aside>

      <div className="workspace-column">
        <header className="topbar">
          <div className="topbar-leading">
            <button
              className="icon-button mobile-menu-button"
              aria-label="Open navigation"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(true)}
            >
              <Icon name="menu" size={19} />
            </button>
            <div className="breadcrumb"><span>DSK</span><Icon name="chevron" size={13} /><strong>{title}</strong></div>
          </div>
          <div className="topbar-actions">
            <ApiState />
            <ProjectSwitcher />
            <Link href="/auth" className="topbar-user" aria-label={session ? `Account ${session.user.email}` : "Sign in"}>
              <span className="account-avatar">{session?.user.email.slice(0, 1).toUpperCase() ?? "?"}</span>
            </Link>
          </div>
        </header>
        <main className="workspace-main">
          <div className="page-container">{children}</div>
          <footer className="app-footer">
            <span>DSK Database Platform</span>
            <span className="footer-status"><span className="health-indicator health-warning" /> Preview build · connected features depend on your API</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
