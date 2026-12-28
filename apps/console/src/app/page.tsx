"use client";

import Link from "next/link";
import { Icon } from "../components/icons";
import {
  EmptyState,
  HealthRow,
  MetricCard,
  Notice,
  PageHeading,
  Panel,
  SectionTitle,
  StatusBadge,
} from "../components/ui";
import { useWorkspace } from "../components/workspace-provider";

export default function OverviewPage() {
  const { apiStatus, databaseStatus, projects, projectsLoaded, session } = useWorkspace();
  const projectCount = projectsLoaded ? String(projects.length) : "—";
  const projectDetail = projectsLoaded
    ? "From your accessible organizations"
    : session
      ? "Open Projects to load workspace data"
      : "Sign in to load your workspace";

  return (
    <>
      <PageHeading
        eyebrow="WORKSPACE / OVERVIEW"
        title="Your data platform, at a glance."
        description="A secure control plane for DSK projects, identity and database services. Live values appear only when the API is connected."
        action={
          <Link className="button button-primary" href="/projects">
            <Icon name="plus" size={16} />
            Projects
          </Link>
        }
      />

      {apiStatus === "offline" ? (
        <Notice tone="warning" title="Backend connection unavailable">
          This console is not connected to the API right now. No project, database or activity data is being simulated.
        </Notice>
      ) : apiStatus === "online" && databaseStatus === "unavailable" ? (
        <Notice tone="danger" title="Control-plane database is not ready">
          The API process responds, but its readiness check cannot reach PostgreSQL. Data actions remain unavailable.
        </Notice>
      ) : null}

      <div className="metric-grid">
        <MetricCard
          label="Accessible projects"
          value={projectCount}
          detail={projectDetail}
          icon="layers"
          tone="yellow"
        />
        <MetricCard
          label="Project databases"
          value="—"
          detail="No database inventory endpoint"
          icon="database"
          tone="teal"
        />
        <MetricCard
          label="API process"
          value={apiStatus === "checking" ? "Checking" : apiStatus === "online" ? "Online" : "Offline"}
          detail="Live liveness probe"
          icon="server"
          tone="blue"
        />
        <MetricCard
          label="Active sessions"
          value="—"
          detail="Session inventory is private"
          icon="shield"
          tone="muted"
        />
      </div>

      <div className="overview-grid">
        <Panel className="overview-health" title="Service health" subtitle="Checks are read from the API; no infrastructure details are exposed to the browser.">
          <div className="health-list">
            <HealthRow
              label="DSK API"
              value={apiStatus === "checking" ? "Checking" : apiStatus === "online" ? "Operational" : "Unavailable"}
              tone={apiStatus === "online" ? "success" : apiStatus === "checking" ? "warning" : "danger"}
              detail="Liveness endpoint"
            />
            <HealthRow
              label="Control-plane PostgreSQL"
              value={databaseStatus === "checking" ? "Checking" : databaseStatus === "ready" ? "Ready" : "Unavailable"}
              tone={databaseStatus === "ready" ? "success" : databaseStatus === "checking" ? "warning" : "danger"}
              detail="Readiness endpoint"
            />
            <HealthRow
              label="Project SQL gateway"
              value="Not yet verified"
              tone="warning"
              detail="Authenticated SQL route exists; a provisioned project query must pass"
            />
          </div>
          <div className="health-footnote">
            <StatusBadge tone="warning">Preview scope</StatusBadge>
            <span>Storage, realtime, functions and audit endpoints are not connected.</span>
          </div>
        </Panel>

        <Panel className="overview-activity" title="Recent activity" subtitle="Audit events will appear here when an audit API is available.">
          <EmptyState
            icon="activity"
            title="No activity feed connected"
            description="There is no audit endpoint wired to this console. Nothing is fabricated for this view."
          />
        </Panel>
      </div>

      <Panel className="quick-links-panel">
        <SectionTitle title="Continue building" detail="Core developer surfaces, with unsupported actions clearly marked." />
        <div className="quick-links-grid">
          <Link className="quick-link-card" href="/projects">
            <span className="quick-link-icon quick-yellow"><Icon name="layers" size={18} /></span>
            <span><strong>Projects</strong><small>View organizations and project status</small></span>
            <Icon name="arrowRight" size={16} />
          </Link>
          <Link className="quick-link-card" href="/database">
            <span className="quick-link-icon quick-teal"><Icon name="database" size={18} /></span>
            <span><strong>Database explorer</strong><small>Schema discovery is awaiting an API</small></span>
            <Icon name="arrowRight" size={16} />
          </Link>
          <Link className="quick-link-card" href="/auth">
            <span className="quick-link-icon quick-blue"><Icon name="shield" size={18} /></span>
            <span><strong>Identity & access</strong><small>Native DSK sign-in and session status</small></span>
            <Icon name="arrowRight" size={16} />
          </Link>
        </div>
      </Panel>

      <div className="overview-bottom-note">
        <span className="note-mark"><Icon name="spark" size={16} /></span>
        <p><strong>Built for clear boundaries.</strong> Project SQL runs through an authenticated DSK gateway; PostgreSQL credentials stay server-side. Storage and realtime remain unavailable until their services are integrated.</p>
      </div>
    </>
  );
}
