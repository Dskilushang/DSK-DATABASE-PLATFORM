"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Icon } from "../../components/icons";
import styles from "./page.module.css";
import {
  ApiError,
  useWorkspace,
  type OrganizationSummary,
  type ProjectSummary,
} from "../../components/workspace-provider";
import {
  Button,
  EmptyState,
  Field,
  Notice,
  PageHeading,
  Panel,
  StatusBadge,
} from "../../components/ui";

interface ProjectDatabaseStatusSummary {
  projectId: string;
  projectStatus: ProjectSummary["status"];
  databaseStatus: "provisioning" | "active" | "rotating" | "failed" | "deleting" | null;
  gateway: "ready" | "not_configured" | "unavailable";
}

function slugFrom(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 63);
}

function statusTone(status: ProjectSummary["status"]): "success" | "warning" | "danger" | "neutral" {
  if (status === "active") return "success";
  if (status === "failed" || status === "suspended") return "danger";
  if (status === "provisioning" || status === "deleting") return "warning";
  return "neutral";
}

export default function ProjectsPage() {
  const {
    apiStatus,
    databaseStatus,
    session,
    request,
    projects,
    setProjects,
    projectsLoaded,
    setProjectsLoaded,
    selectedProject,
    setSelectedProject,
  } = useWorkspace();
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectSlug, setProjectSlug] = useState("");
  const [organizationForProject, setOrganizationForProject] = useState("");
  const [saving, setSaving] = useState(false);
  const [projectDatabaseStatuses, setProjectDatabaseStatuses] = useState<Record<string, ProjectDatabaseStatusSummary | null>>({});
  const [projectDatabaseStatusErrors, setProjectDatabaseStatusErrors] = useState<Record<string, string>>({});
  const [provisioningProjectId, setProvisioningProjectId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setPageError("");
    try {
      const rows = await request<OrganizationSummary[]>("/organizations");
      setOrganizations(rows);
      if (rows.length === 0) {
        setProjectDatabaseStatuses({});
        setProjects([]);
        setProjectsLoaded(true);
        setSelectedProject(null);
        return;
      }
      const projectGroups = await Promise.all(
        rows.map(async (organization) => ({
          organization,
          projects: await request<ProjectSummary[]>(`/organizations/${organization.id}/projects`),
        })),
      );
      const loadedProjects = projectGroups.flatMap(({ projects: organizationProjects }) => organizationProjects);
      setProjectDatabaseStatuses({});
      setProjects(loadedProjects);
      setProjectsLoaded(true);
      setOrganizationForProject((current) =>
        rows.some((organization) => organization.id === current) ? current : rows[0]?.id ?? "",
      );
      setSelectedProject((current) => {
        if (!current) return null;
        return loadedProjects.find((project) => project.id === current.id) ?? null;
      });
    } catch (caught) {
      setPageError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Could not load organizations and projects.");
      setProjectsLoaded(false);
    } finally {
      setLoading(false);
    }
  }, [request, session, setProjects, setProjectsLoaded, setSelectedProject]);

  useEffect(() => {
    if (!session) {
      setOrganizations([]);
      setProjectDatabaseStatuses({});
      setProjects([]);
      setProjectsLoaded(false);
      setSelectedProject(null);
      setLoading(false);
      return;
    }
    if (apiStatus === "online" && databaseStatus === "ready") void loadWorkspace();
  }, [session, apiStatus, databaseStatus, loadWorkspace, setProjects, setProjectsLoaded, setSelectedProject]);

  useEffect(() => {
    if (!session || !projects.length) {
      setProjectDatabaseStatuses({});
      setProjectDatabaseStatusErrors({});
      return;
    }

    let cancelled = false;
    setProjectDatabaseStatuses({});
    setProjectDatabaseStatusErrors({});

    const loadDatabaseStatuses = async () => {
      const entries = await Promise.all(
        projects.map(async (project) => {
          try {
            const status = await request<ProjectDatabaseStatusSummary>(
              `/organizations/${project.organizationId}/projects/${project.id}/database`,
            );
            return { projectId: project.id, status, error: null };
          } catch (caught) {
            return {
              projectId: project.id,
              status: null,
              error: caught instanceof Error
                ? caught.message
                : "Impossible de vérifier le statut de la base de données.",
            };
          }
        }),
      );
      if (!cancelled) {
        setProjectDatabaseStatuses(
          Object.fromEntries(entries.map(({ projectId, status }) => [projectId, status])),
        );
        setProjectDatabaseStatusErrors(
          Object.fromEntries(
            entries
              .filter((entry) => entry.error)
              .map(({ projectId, error }) => [projectId, error as string]),
          ),
        );
      }
    };

    void loadDatabaseStatuses();
    return () => {
      cancelled = true;
    };
  }, [projects, request, session]);

  const eligibleOrganizations = useMemo(
    () => organizations.filter((organization) => organization.role === "owner" || organization.role === "admin"),
    [organizations],
  );
  const organizationNames = useMemo(
    () => new Map(organizations.map((organization) => [organization.id, organization.name])),
    [organizations],
  );

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setPageError("");
    setActionMessage("");
    const slug = organizationSlug || slugFrom(organizationName);
    try {
      const created = await request<OrganizationSummary>("/organizations", {
        method: "POST",
        body: JSON.stringify({ name: organizationName.trim(), slug }),
      });
      setActionMessage(`Organization “${created.name}” created.`);
      setOrganizationName("");
      setOrganizationSlug("");
      await loadWorkspace();
    } catch (caught) {
      setPageError(caught instanceof Error ? caught.message : "Organization creation failed.");
    } finally {
      setSaving(false);
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationForProject) return;
    setSaving(true);
    setPageError("");
    setActionMessage("");
    const slug = projectSlug || slugFrom(projectName);
    try {
      const created = await request<ProjectSummary>(`/organizations/${organizationForProject}/projects`, {
        method: "POST",
        body: JSON.stringify({ name: projectName.trim(), slug }),
      });
      setActionMessage(`Project “${created.name}” created with status ${created.status}.`);
      setProjectName("");
      setProjectSlug("");
      await loadWorkspace();
      setSelectedProject(created);
    } catch (caught) {
      setPageError(caught instanceof Error ? caught.message : "Project creation failed.");
    } finally {
      setSaving(false);
    }
  }

  async function provisionSelectedProjectDatabase() {
    if (!selectedProject || provisioningProjectId) return;
    const project = selectedProject;
    setProvisioningProjectId(project.id);
    setPageError("");
    setActionMessage("");
    try {
      const result = await request<{
        projectId: string;
        databaseName: string;
        status: "active";
        gateway: "ready" | "not_configured";
      }>(`/organizations/${project.organizationId}/projects/${project.id}/database`, {
        method: "POST",
      });
      setActionMessage(
        result.gateway === "ready"
          ? "La base PostgreSQL cliente est créée et la passerelle SQL est prête."
          : "La base PostgreSQL est créée, mais la passerelle SQL nécessite encore la configuration des identifiants.",
      );
      setProjects((current) =>
        current.map((item) =>
          item.id === project.id ? { ...item, status: "active" } : item,
        ),
      );
      await loadWorkspace();
    } catch (caught) {
      setPageError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : "Le provisionnement de la base PostgreSQL a échoué.",
      );
    } finally {
      setProvisioningProjectId(null);
    }
  }

  const canCreateProject = Boolean(session && eligibleOrganizations.length && apiStatus === "online" && databaseStatus === "ready");
  const selectedOrganization = selectedProject
    ? organizations.find((organization) => organization.id === selectedProject.organizationId)
    : undefined;
  const canManageMembers = selectedOrganization?.role === "owner" || selectedOrganization?.role === "admin";

  return (
    <>
      <PageHeading
        eyebrow="WORKSPACE / PROJECTS"
        title="Projects"
        description="Organize database resources by project. This list is loaded from your authenticated DSK organizations; no sample projects are inserted."
        action={
          <Button type="button" icon="plus" disabled={!canCreateProject} onClick={() => document.getElementById("create-project-form")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
            New project
          </Button>
        }
      />

      {!session ? (
        <Notice tone="info" title="Sign in to load projects">
          Organization and project data is private. <Link className="inline-link" href="/auth">Sign in with DSK</Link> to request it from the API.
        </Notice>
      ) : apiStatus !== "online" ? (
        <Notice tone="warning" title="API unavailable">Project actions are disabled until the DSK API responds.</Notice>
      ) : databaseStatus !== "ready" ? (
        <Notice tone="danger" title="PostgreSQL is not ready">The API is online, but project reads and writes require the control-plane database.</Notice>
      ) : null}
      {pageError ? <Notice tone="danger" title="Project request failed">{pageError}</Notice> : null}
      {actionMessage ? <Notice tone="success" title="Request completed">{actionMessage}</Notice> : null}

      <Panel
        className={styles.organizationsPanel ?? ""}
        title="Your organizations"
        subtitle="Organization boundaries and membership access."
        action={organizations.length ? <StatusBadge tone="success">{organizations.length} available</StatusBadge> : undefined}
      >
        {!session ? (
          <EmptyState icon="users" title="Sign in to view organizations" description="Your organization list is private and is loaded from the DSK API." />
        ) : loading ? (
          <div className="skeleton-list" aria-label="Loading organizations"><span /><span /><span /></div>
        ) : organizations.length ? (
          <div className={styles.organizationList}>
            {organizations.map((organization) => {
              const canManage = organization.role === "owner" || organization.role === "admin";
              return (
                <article className={styles.organizationRow} key={organization.id}>
                  <span className={styles.organizationAvatar}><Icon name="users" size={17} /></span>
                  <span className={styles.organizationInfo}>
                    <strong>{organization.name}</strong>
                    <small>{organization.slug}</small>
                  </span>
                  <StatusBadge tone={organization.role === "owner" ? "accent" : organization.role === "admin" ? "success" : "neutral"}>
                    {organization.role}
                  </StatusBadge>
                  {canManage ? (
                    <Link className="button button-secondary" href={`/organizations/${organization.id}/members`}>
                      Members
                    </Link>
                  ) : (
                    <span className={styles.memberAccessLabel}>Admin access required</span>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState icon="users" title="No organizations yet" description="Create an organization to establish your first workspace boundary." />
        )}
      </Panel>

      <div className="projects-layout">
        <Panel className="projects-panel" title="Your projects" subtitle={session ? "Only organizations and projects visible to your DSK principal are shown." : "Sign in to request your organization list."} action={loading ? <span className="inline-loading">Loading live data…</span> : projectsLoaded ? <StatusBadge tone="success">API data</StatusBadge> : <StatusBadge tone="neutral">Not loaded</StatusBadge>}>
          {!session ? (
            <EmptyState icon="layers" title="No authenticated workspace" description="Project data is not available until you sign in. The console does not show placeholder projects." action={<Link className="button button-secondary" href="/auth">Go to authentication</Link>} />
          ) : loading ? (
            <div className="skeleton-list" aria-label="Loading projects"><span /><span /><span /></div>
          ) : projects.length ? (
            <div className="project-list">
              {projects.map((project) => (
                <article className={`project-row ${selectedProject?.id === project.id ? "project-row-selected" : ""}`} key={project.id}>
                  <span className="project-symbol"><Icon name="database" size={19} /></span>
                  <div className="project-main-info">
                    <button className="project-name-button" onClick={() => setSelectedProject(project)}>{project.name}</button>
                    <span className="project-slug">{organizationNames.get(project.organizationId) ?? "Organization"} <span>/</span> {project.slug}</span>
                  </div>
                  <div className="project-status-cell">
                    <StatusBadge tone={statusTone(project.status)}>{project.status}</StatusBadge>
                    <small>
                      {projectDatabaseStatuses[project.id] === undefined
                        ? "Database status loading…"
                        : projectDatabaseStatuses[project.id] === null
                          ? "Database status unavailable"
                          : projectDatabaseStatuses[project.id]?.gateway === "not_configured"
                            ? "Database provisioning not configured"
                            : projectDatabaseStatuses[project.id]?.databaseStatus === "active"
                              ? "Customer database active"
                              : projectDatabaseStatuses[project.id]?.databaseStatus === "provisioning"
                                ? "Database provisioning"
                                : projectDatabaseStatuses[project.id]?.databaseStatus === "failed"
                                  ? "Database provisioning failed"
                                  : "No customer database"}
                    </small>
                  </div>
                  <div className="project-created-cell"><span>Created</span><strong>{new Date(project.createdAt).toLocaleDateString()}</strong></div>
                  <button className="icon-button project-select-button" aria-label={`Select ${project.name}`} onClick={() => setSelectedProject(project)}><Icon name="arrowRight" size={17} /></button>
                </article>
              ))}
            </div>
          ) : projectsLoaded ? (
            <EmptyState icon="layers" title={organizations.length ? "No projects yet" : "Create an organization first"} description={organizations.length ? "Create a project in an organization where you are an owner or admin." : "An organization is the first workspace boundary. Create one to add projects."} />
          ) : (
            <EmptyState icon="server" title="Waiting for API" description="When the API and database are ready, your accessible projects will load here." />
          )}
          <div className="projects-panel-footer">
            <span><Icon name="shield" size={14} /> Access checked by the API on every request</span>
            <span>{projectsLoaded ? `${projects.length} accessible` : "No project count loaded"}</span>
          </div>
        </Panel>

        <div className="project-actions-column">
          <Panel className="form-panel" title="Create organization" subtitle="The authenticated creator becomes its owner.">
            {session ? (
              <form className="form-stack" onSubmit={(event) => void createOrganization(event)}>
                <Field label="Organization name" value={organizationName} onChange={(event) => { setOrganizationName(event.target.value); if (!organizationSlug) setOrganizationSlug(slugFrom(event.target.value)); }} maxLength={120} required disabled={!session || apiStatus !== "online" || databaseStatus !== "ready" || saving} placeholder="Acme Studio" />
                <Field label="URL slug" value={organizationSlug} onChange={(event) => setOrganizationSlug(event.target.value)} maxLength={63} pattern="[a-z0-9]+(-[a-z0-9]+)*" required disabled={!session || apiStatus !== "online" || databaseStatus !== "ready"} placeholder="acme-studio" hint="Lowercase letters, numbers and single hyphens." />
                <Button type="submit" variant="secondary" icon="plus" disabled={!session || apiStatus !== "online" || databaseStatus !== "ready" || saving || !organizationName.trim() || !organizationSlug}>Create organization</Button>
              </form>
            ) : <EmptyState icon="users" title="Sign in required" description="Organization creation uses your authenticated DSK UUID." />}
          </Panel>

          <Panel className="form-panel" title="Create project" subtitle="Only organization owners and admins can create projects." >
            {eligibleOrganizations.length ? (
              <form id="create-project-form" className="form-stack" onSubmit={(event) => void createProject(event)}>
                <label className="field"><span className="field-label">Organization</span><select className="input" value={organizationForProject || eligibleOrganizations[0]?.id || ""} onChange={(event) => setOrganizationForProject(event.target.value)} disabled={!canCreateProject || saving}>{eligibleOrganizations.map((organization) => <option value={organization.id} key={organization.id}>{organization.name} · {organization.role}</option>)}</select></label>
                <Field label="Project name" value={projectName} onChange={(event) => { setProjectName(event.target.value); if (!projectSlug) setProjectSlug(slugFrom(event.target.value)); }} maxLength={120} required disabled={!canCreateProject || saving} placeholder="Production API" />
                <Field label="Project slug" value={projectSlug} onChange={(event) => setProjectSlug(event.target.value)} maxLength={63} pattern="[a-z0-9]+(-[a-z0-9]+)*" required disabled={!canCreateProject || saving} placeholder="production-api" />
                <Button type="submit" icon="plus" disabled={!canCreateProject || saving || !projectName.trim() || !projectSlug}>{saving ? "Creating…" : "Create project"}</Button>
              </form>
            ) : (
              <EmptyState icon="users" title={session ? "Owner/admin access required" : "Sign in required"} description={session ? "Create an organization or request an owner/admin role before creating a project." : "Sign in with a verified DSK identity to create a project."} />
            )}
            <p className="panel-note">Database provisioning, member management and project settings are separate integrations. Creating metadata does not create a customer database.</p>
          </Panel>
        </div>
      </div>

      <Panel className="project-capabilities-panel" title="Project details" subtitle="Only fields returned by the current API are shown.">
        {selectedProject ? (
          <>
          {projectDatabaseStatusErrors[selectedProject.id] ? (
            <Notice tone="danger" title="Impossible de vérifier le statut de la base">
              {projectDatabaseStatusErrors[selectedProject.id]} Le bouton de création reste bloqué pour éviter de lancer un provisionnement sans connaître l&apos;état réel de la ressource.
            </Notice>
          ) : null}
          <div className="project-detail-grid">
            <div><span>Project</span><strong>{selectedProject.name}</strong></div>
            <div><span>Slug</span><strong className="mono-text">{selectedProject.slug}</strong></div>
            <div><span>Status</span><StatusBadge tone={statusTone(selectedProject.status)}>{selectedProject.status}</StatusBadge></div>
            <div><span>Organization</span><strong>{organizationNames.get(selectedProject.organizationId) ?? selectedProject.organizationId}</strong></div>
            <div><span>Customer database</span><strong>
              {projectDatabaseStatuses[selectedProject.id] === undefined
                ? "Checking…"
                : projectDatabaseStatuses[selectedProject.id] === null
                  ? "Status unavailable"
                  : projectDatabaseStatuses[selectedProject.id]?.databaseStatus ?? "Not created"}
            </strong></div>
            <div><span>SQL gateway</span><strong>
              {projectDatabaseStatuses[selectedProject.id]?.gateway === "ready"
                ? "Ready"
                : projectDatabaseStatuses[selectedProject.id]?.gateway === "not_configured"
                  ? "Not configured"
                  : projectDatabaseStatuses[selectedProject.id]?.gateway === "unavailable"
                    ? "Unavailable"
                    : "Not checked"}
            </strong></div>
            <div className="project-detail-unavailable"><span>Organization members</span>{canManageMembers && selectedProject ? <Link className="button button-secondary" href={`/organizations/${selectedProject.organizationId}/members`}>Manage members</Link> : <strong>{session ? "Owner/admin access required" : "Sign in to view"}</strong>}</div>
          </div>
          {projectDatabaseStatuses[selectedProject.id]?.databaseStatus !== "active" ? (
            <div className="form-stack">
              <p className="panel-note">
                Crée une base PostgreSQL Neon dédiée à ce projet. Cette opération provisionne une ressource distante.
              </p>
              <Button
                type="button"
                icon="database"
                disabled={!session || apiStatus !== "online" || databaseStatus !== "ready" || provisioningProjectId !== null || projectDatabaseStatuses[selectedProject.id] === null}
                onClick={() => void provisionSelectedProjectDatabase()}
              >
                {provisioningProjectId === selectedProject.id
                  ? "Provisionnement en cours…"
                  : projectDatabaseStatuses[selectedProject.id]?.databaseStatus === "provisioning"
                    ? "Provisionnement en cours…"
                    : "Créer la base PostgreSQL"}
              </Button>
            </div>
          ) : null}
          </>
        ) : (
          <EmptyState icon="table" title="Select a project" description="Choose a project above to inspect the metadata the control-plane API actually provides." />
        )}
      </Panel>
    </>
  );
}
