"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "./icons";
import {
  Button,
  EmptyState,
  HealthRow,
  MetricCard,
  Notice,
  PageHeading,
  Panel,
  SectionTitle,
  StatusBadge,
} from "./ui";
import { useWorkspace, type ProjectSummary } from "./workspace-provider";

function UnavailableNotice({ feature }: { feature: string }) {
  return (
    <Notice tone="warning" title={`${feature} integration pending`}>
      The current backend has no endpoint for this surface. The console will not fabricate records or claim a successful operation.
    </Notice>
  );
}

export function DatabaseExplorerPage() {
  const { selectedProject, session, request, setProjects, setSelectedProject } = useWorkspace();
  const [view, setView] = useState<"tables" | "columns">("tables");
  const [projectDatabaseStatus, setProjectDatabaseStatus] = useState<{
    projectId: string;
    projectStatus: string;
    databaseStatus: string | null;
    gateway: "ready" | "not_configured" | "unavailable";
  } | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [operationNotice, setOperationNotice] = useState<string | null>(null);
  const [tables, setTables] = useState<Array<{
    table_schema: string;
    table_name: string;
    table_type: string;
    columns: Array<{ name: string; dataType: string; nullable: string; ordinal: number }>;
  }>>([]);
  const [selectedTableKey, setSelectedTableKey] = useState("");
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogUsage, setCatalogUsage] = useState<{
    requestsUsed: number;
    dailyLimit: number;
    remaining: number;
  } | null>(null);
  const selectedProjectId = selectedProject?.id;
  const selectedOrganizationId = selectedProject?.organizationId;
  const accessToken = session?.accessToken;

  useEffect(() => {
    let current = true;
    setProjectDatabaseStatus(null);
    setTables([]);
    setSelectedTableKey("");
    setCatalogUsage(null);
    if (!selectedProjectId || !selectedOrganizationId || !accessToken) {
      setLoadingStatus(false);
      return () => { current = false; };
    }

    setLoadingStatus(true);
    void request<{
      projectId: string;
      projectStatus: string;
      databaseStatus: string | null;
      gateway: "ready" | "not_configured" | "unavailable";
    }>(`/organizations/${selectedOrganizationId}/projects/${selectedProjectId}/database`)
      .then((status) => {
        if (current) setProjectDatabaseStatus(status);
      })
      .catch((error: unknown) => {
        if (current) setOperationError(error instanceof Error ? error.message : "Database status is unavailable.");
      })
      .finally(() => {
        if (current) setLoadingStatus(false);
      });

    return () => { current = false; };
  }, [request, selectedOrganizationId, selectedProjectId, accessToken]);

  const databaseReady = projectDatabaseStatus?.databaseStatus === "active";
  const gatewayReady = projectDatabaseStatus?.gateway === "ready";

  const refreshCatalog = useCallback(async () => {
    if (!selectedProjectId || !selectedOrganizationId || !accessToken || !databaseReady || !gatewayReady) {
      setTables([]);
      setSelectedTableKey("");
      setCatalogUsage(null);
      return;
    }

    setLoadingCatalog(true);
    setCatalogError(null);
    const sql = `SELECT
      t.table_schema,
      t.table_name,
      t.table_type,
      COALESCE(
        json_agg(
          json_build_object(
            'name', c.column_name,
            'dataType', c.data_type,
            'nullable', c.is_nullable,
            'ordinal', c.ordinal_position
          ) ORDER BY c.ordinal_position
        ) FILTER (WHERE c.column_name IS NOT NULL),
        '[]'::json
      ) AS columns
    FROM information_schema.tables AS t
    LEFT JOIN information_schema.columns AS c
      ON c.table_schema = t.table_schema
     AND c.table_name = t.table_name
    WHERE t.table_schema NOT IN ('pg_catalog', 'information_schema')
      AND t.table_type IN ('BASE TABLE', 'VIEW')
    GROUP BY t.table_schema, t.table_name, t.table_type
    ORDER BY t.table_schema, t.table_name
    LIMIT 500`;

    try {
      const response = await request<{
        rows: Array<{
          table_schema: string;
          table_name: string;
          table_type: string;
          columns: Array<{ name: string; dataType: string; nullable: string; ordinal: number }>;
        }>;
        usage: { requestsUsed: number; dailyLimit: number; remaining: number };
      }>(
        `/organizations/${selectedOrganizationId}/projects/${selectedProjectId}/database/query`,
        { method: "POST", body: JSON.stringify({ sql, parameters: [] }) },
      );
      const loadedTables = response.rows.map((row) => ({
        table_schema: row.table_schema,
        table_name: row.table_name,
        table_type: row.table_type,
        columns: Array.isArray(row.columns) ? row.columns : [],
      }));
      setTables(loadedTables);
      setSelectedTableKey((current) =>
        loadedTables.some((table) => `${table.table_schema}.${table.table_name}` === current)
          ? current
          : loadedTables[0]
            ? `${loadedTables[0].table_schema}.${loadedTables[0].table_name}`
            : "",
      );
      setCatalogUsage(response.usage);
    } catch (error) {
      setTables([]);
      setSelectedTableKey("");
      setCatalogError(error instanceof Error ? error.message : "Schema discovery failed.");
    } finally {
      setLoadingCatalog(false);
    }
  }, [
    accessToken,
    databaseReady,
    gatewayReady,
    request,
    selectedOrganizationId,
    selectedProjectId,
  ]);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  const provisionDatabase = async () => {
    if (!selectedProject || !session || provisioning) return;
    setProvisioning(true);
    setOperationError(null);
    setOperationNotice(null);
    try {
      const created = await request<{
        projectId: string;
        databaseName: string;
        status: "active";
        gateway: "ready" | "not_configured";
      }>(
        `/organizations/${selectedProject.organizationId}/projects/${selectedProject.id}/database`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setProjectDatabaseStatus({
        projectId: created.projectId,
        projectStatus: "active",
        databaseStatus: "active",
        gateway: created.gateway,
      });
      setSelectedProject((current) => current?.id === created.projectId ? { ...current, status: "active" } : current);
      setProjects((current) => current.map((project) => project.id === created.projectId ? { ...project, status: "active" } : project));
      setOperationNotice(created.gateway === "ready"
        ? `Project database ${created.databaseName} is ready. Runtime credentials remain server-side; SQL goes through the DSK gateway.`
        : "Project database was created, but the SQL gateway is unavailable. Check the API's server-side data-plane and credential-encryption configuration.");
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : "Project database provisioning failed.");
    } finally {
      setProvisioning(false);
    }
  };

  const deleteDatabase = async () => {
    if (!selectedProject || !session || deleting || provisioning) return;
    const accepted = window.confirm(
      `Permanently delete the PostgreSQL database and all data for “${selectedProject.name}”? This cannot be undone.`,
    );
    if (!accepted) return;

    setDeleting(true);
    setOperationError(null);
    setOperationNotice(null);
    try {
      const deleted = await request<{
        projectId: string;
        deleted: true;
        projectStatus: "pending";
      }>(
        `/organizations/${selectedProject.organizationId}/projects/${selectedProject.id}/database`,
        { method: "DELETE" },
      );
      setProjectDatabaseStatus({
        projectId: deleted.projectId,
        projectStatus: deleted.projectStatus,
        databaseStatus: null,
        gateway: "unavailable",
      });
      setSelectedProject((current) =>
        current?.id === deleted.projectId
          ? { ...current, status: deleted.projectStatus }
          : current,
      );
      setProjects((current) =>
        current.map((project) =>
          project.id === deleted.projectId
            ? { ...project, status: deleted.projectStatus }
            : project,
        ),
      );
      setOperationNotice(
        "The project database and runtime role were removed. Its data is permanently deleted; provision a new database to start over.",
      );
    } catch (error) {
      setOperationError(
        error instanceof Error ? error.message : "Project database deletion failed.",
      );
    } finally {
      setDeleting(false);
    }
  };

  const selectedTable = tables.find(
    (table) => `${table.table_schema}.${table.table_name}` === selectedTableKey,
  );

  return (
    <>
      <PageHeading
        eyebrow="DATA / EXPLORER"
        title="Database explorer"
        description="Discover real PostgreSQL tables, views and columns through the authenticated DSK SQL gateway. Catalog reads are subject to project permissions and query limits."
        action={
          <div className="button-row">
            <Button
              variant="secondary"
              icon="activity"
              disabled={!gatewayReady || loadingCatalog || provisioning || deleting}
              onClick={() => void refreshCatalog()}
            >
              {loadingCatalog ? "Refreshing…" : "Refresh schema"}
            </Button>
            <Button
              variant="secondary"
              icon="database"
              disabled={!selectedProject || !session || provisioning || deleting || databaseReady}
              onClick={() => void provisionDatabase()}
            >
              {provisioning ? "Provisioning…" : databaseReady ? "Database active" : selectedProject?.status === "failed" ? "Retry provisioning" : "Provision database"}
            </Button>
            <Button
              variant="danger"
              icon="trash"
              disabled={!selectedProject || !session || provisioning || deleting || !databaseReady}
              onClick={() => void deleteDatabase()}
            >
              {deleting ? "Deleting…" : "Delete database"}
            </Button>
          </div>
        }
      />
      {!session ? <Notice tone="info" title="Sign in required">Sign in with a DSK account to provision or inspect a project database.</Notice> : null}
      {operationError ? <Notice tone="danger" title="Database operation failed">{operationError}</Notice> : null}
      {operationNotice ? <Notice tone={gatewayReady ? "success" : "warning"} title={gatewayReady ? "Gateway ready" : "Gateway unavailable"}>{operationNotice}</Notice> : null}
      {projectDatabaseStatus?.gateway === "not_configured" ? <Notice tone="warning" title="SQL gateway configuration is incomplete">Configure the API&apos;s server-side data-plane PostgreSQL settings and DATA_PLANE_CREDENTIALS_KEY. Existing databases without encrypted runtime credentials must be rotated after configuration.</Notice> : null}
      {catalogError ? <Notice tone="danger" title="Schema discovery failed">{catalogError}</Notice> : null}
      <div className="explorer-toolbar">
        <div className="explorer-project">
          <span className="explorer-icon"><Icon name="database" size={17} /></span>
          <span><small>Selected project</small><strong>{selectedProject?.name ?? "No project selected"}</strong></span>
        </div>
        <StatusBadge tone={loadingStatus || loadingCatalog ? "warning" : gatewayReady ? "success" : databaseReady ? "warning" : "neutral"}>
          {loadingStatus ? "Checking project database" : loadingCatalog ? "Loading schema" : gatewayReady ? "SQL gateway ready" : databaseReady ? "Database active · gateway unavailable" : projectDatabaseStatus?.databaseStatus ?? "Not provisioned"}
        </StatusBadge>
      </div>
      <div className="explorer-layout">
        <Panel className="explorer-tree" title="Schema" subtitle={loadingCatalog ? "Loading catalog…" : `${tables.length} tables/views`}>
          <div className="explorer-tabs" role="tablist" aria-label="Database object view">
            <button role="tab" aria-selected={view === "tables"} className={view === "tables" ? "explorer-tab explorer-tab-active" : "explorer-tab"} onClick={() => setView("tables")}>Tables</button>
            <button role="tab" aria-selected={view === "columns"} className={view === "columns" ? "explorer-tab explorer-tab-active" : "explorer-tab"} onClick={() => setView("columns")}>Columns</button>
          </div>
          {!gatewayReady ? (
            <EmptyState icon="database" title="Gateway not ready" description="Schema discovery becomes available when this project's database and encrypted runtime credentials are active." />
          ) : loadingCatalog ? (
            <div className="skeleton-list" aria-label="Loading database schema"><span /><span /><span /></div>
          ) : tables.length ? (
            <div className="project-list">
              {tables.map((table) => {
                const key = `${table.table_schema}.${table.table_name}`;
                return (
                  <article className={selectedTableKey === key ? "project-row project-row-selected" : "project-row"} key={key}>
                    <span className="project-symbol"><Icon name="table" size={17} /></span>
                    <div className="project-main-info">
                      <button className="project-name-button" onClick={() => { setSelectedTableKey(key); setView("columns"); }}>{table.table_name}</button>
                      <span className="project-slug">{table.table_schema} · {table.table_type === "VIEW" ? "View" : "Table"}</span>
                    </div>
                    <StatusBadge tone="neutral">{table.columns.length} columns</StatusBadge>
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyState icon="table" title="No application tables found" description="The catalog query returned no user tables or views in this project database." />
          )}
        </Panel>
        <Panel className="explorer-content" title={selectedTable ? selectedTable.table_name : "Table structure"} subtitle={selectedTable ? `${selectedTable.table_schema} · ${selectedTable.table_type}` : "Select a table to inspect its columns"}>
          {selectedTable ? (
            <>
              <div className="explorer-tabs" role="tablist" aria-label="Table structure view">
                <button role="tab" aria-selected={view === "tables"} className={view === "tables" ? "explorer-tab explorer-tab-active" : "explorer-tab"} onClick={() => setView("tables")}>Tables</button>
                <button role="tab" aria-selected={view === "columns"} className={view === "columns" ? "explorer-tab explorer-tab-active" : "explorer-tab"} onClick={() => setView("columns")}>Columns</button>
              </div>
              {view === "columns" ? (
                <div className="settings-list">
                  {selectedTable.columns.map((column) => (
                    <div key={column.name}>
                      <span>{column.name}</span>
                      <strong>{column.dataType} · {column.nullable === "YES" ? "Nullable" : "Not null"}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="explorer-table-wrap">
                  <div className="table-toolbar"><span className="table-context"><Icon name="table" size={15} /> {selectedTable.table_schema}.{selectedTable.table_name}</span><StatusBadge tone="neutral">{selectedTable.columns.length} columns</StatusBadge></div>
                  <p className="panel-note">Select the Columns tab to inspect field names, PostgreSQL types and nullability. Row preview is available through the SQL editor.</p>
                </div>
              )}
            </>
          ) : (
            <EmptyState icon="table" title="Select a table" description="Choose a table or view from the schema list. Its columns and PostgreSQL types will appear here." />
          )}
          {catalogUsage ? <p className="panel-note">Gateway usage: {catalogUsage.requestsUsed}/{catalogUsage.dailyLimit} daily queries · {catalogUsage.remaining} remaining. Refreshing the schema uses one query request.</p> : null}
        </Panel>
      </div>
      <p className="panel-note">Runtime credentials remain encrypted on the API server and are never returned to the browser. Catalog discovery uses the project&apos;s scoped DSK gateway and its configured query limits.</p>
    </>
  );
}


export function SqlEditorPage() {
  const {
    selectedProject,
    session,
    request,
    projects,
    projectsLoaded,
    setProjects,
    setProjectsLoaded,
    setSelectedProject,
  } = useWorkspace();
  const [query, setQuery] = useState("");
  const [parameterText, setParameterText] = useState("[]");
  const [result, setResult] = useState<{
    command: string;
    rowCount: number;
    columns: Array<{ name: string; dataTypeId: number }>;
    rows: Array<Record<string, unknown>>;
    rowsTruncated: boolean;
    readOnly: boolean;
    durationMs: number;
    usage: { periodStart: string; requestsUsed: number; dailyLimit: number; remaining: number };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const lineCount = Math.max(8, query.split("\n").length);
  const canRun = Boolean(selectedProject && session && query.trim() && !running);

  useEffect(() => {
    if (!session || projectsLoaded) return;
    let cancelled = false;

    const loadProjects = async () => {
      try {
        const organizations = await request<Array<{ id: string }>>("/organizations");
        const groups = await Promise.all(
          organizations.map(async (organization) => ({
            projects: await request<ProjectSummary[]>(
              `/organizations/${organization.id}/projects`,
            ),
          })),
        );
        const loadedProjects = groups.flatMap((group) => group.projects);
        if (cancelled) return;

        setProjects(loadedProjects);
        setProjectsLoaded(true);
        const savedProjectId = window.localStorage.getItem("dsk.selectedProjectId");
        const restoredProject = loadedProjects.find((project) => project.id === savedProjectId);
        if (restoredProject) {
          setSelectedProject(restoredProject);
        } else if (loadedProjects.length === 1) {
          setSelectedProject(loadedProjects[0] ?? null);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Could not load your projects.");
        }
      }
    };

    void loadProjects();
    return () => {
      cancelled = true;
    };
  }, [session, projectsLoaded, request, setProjects, setProjectsLoaded, setSelectedProject]);

  useEffect(() => {
    if (!session || !projectsLoaded || selectedProject || projects.length === 0) return;
    const savedProjectId = window.localStorage.getItem("dsk.selectedProjectId");
    const restoredProject = projects.find((project) => project.id === savedProjectId);
    if (restoredProject) {
      setSelectedProject(restoredProject);
    } else if (projects.length === 1) {
      setSelectedProject(projects[0] ?? null);
    }
  }, [session, projectsLoaded, projects, selectedProject, setSelectedProject]);

  const runQuery = async () => {
    if (!selectedProject || !session || !query.trim() || running) return;
    let parameters: unknown;
    try {
      parameters = JSON.parse(parameterText);
      if (!Array.isArray(parameters)) throw new Error("Parameters must be a JSON array.");
    } catch (parameterError) {
      setError(parameterError instanceof Error ? parameterError.message : "Parameters must be a valid JSON array.");
      return;
    }
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const nextResult = await request<typeof result>(
        `/organizations/${selectedProject.organizationId}/projects/${selectedProject.id}/database/query`,
        { method: "POST", body: JSON.stringify({ sql: query, parameters }) },
      );
      setResult(nextResult);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The SQL request failed.");
    } finally {
      setRunning(false);
    }
  };

  const formatCell = (value: unknown): string => {
    if (value === null) return "NULL";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    try {
      return JSON.stringify(value) ?? "";
    } catch {
      return "[unserializable value]";
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="DATA / QUERY WORKBENCH"
        title="SQL editor"
        description="Run a single, parameterized SQL statement against the selected project through DSK's server-side gateway. PostgreSQL credentials stay on the API server."
        action={<Button icon="terminal" disabled={!canRun} onClick={() => void runQuery()}>{running ? "Running…" : "Run query"}</Button>}
      />
      {!session ? <Notice tone="info" title="Sign in required">Sign in to execute a query with your DSK identity and project permissions.</Notice> : null}
      {!selectedProject ? <Notice tone="info" title="Select a project">Choose an authorized project from the workspace header before sending SQL.</Notice> : null}
      {error ? <Notice tone="danger" title="SQL request failed">{error}</Notice> : null}
      <Panel className="sql-workspace-panel">
        <div className="sql-toolbar">
          <div className="sql-target"><span className="sql-target-icon"><Icon name="database" size={16} /></span><span><small>Target</small><strong>{selectedProject?.name ?? "Select a project"}</strong></span><StatusBadge tone={selectedProject?.status === "active" ? "success" : selectedProject ? "warning" : "neutral"}>{selectedProject?.status === "active" ? "Gateway request scoped" : selectedProject?.status ?? "No project"}</StatusBadge></div>
          <div className="sql-toolbar-actions">
            {projects.length > 1 ? (
              <label className="field-label">
                Project
                <select
                  className="input"
                  value={selectedProject?.id ?? ""}
                  onChange={(event) => setSelectedProject(projects.find((project) => project.id === event.target.value) ?? null)}
                >
                  <option value="">Select a project</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>{project.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <span className="shortcut-hint">Single statement · parameters bound server-side</span>
            <Button variant="secondary" icon="play" disabled={!canRun} onClick={() => void runQuery()}>{running ? "Running…" : "Run query"}</Button>
          </div>
        </div>
        <div className="editor-frame">
          <div className="editor-gutter" aria-hidden="true">{Array.from({ length: lineCount }, (_, index) => <span key={index}>{String(index + 1).padStart(2, "0")}</span>)}</div>
          <textarea
            aria-label="SQL query editor"
            className="sql-textarea"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="-- Write one SQL statement. Use $1, $2, ... for bound parameters.
-- Project and role authorization is checked server-side."
          />
        </div>
        <label className="sql-parameters-field">
          <span>Bound parameters · JSON array</span>
          <textarea
            aria-label="SQL parameter values as JSON"
            className="sql-parameters-textarea"
            spellCheck={false}
            value={parameterText}
            onChange={(event) => setParameterText(event.target.value)}
            placeholder='["first value", 42, null]'
          />
          <small>Use $1, $2, … in SQL. Values are sent separately from the statement.</small>
        </label>
        <div className="editor-statusbar"><span><span className={`health-indicator ${running ? "health-warning" : session && selectedProject ? "health-success" : "health-warning"}`} />{running ? "Executing" : session && selectedProject ? "Authenticated request" : "Not ready"}</span><span>{selectedProject ? `Project · ${selectedProject.id}` : "No database target"}</span><span>{query.split("\n").length} lines</span></div>
      </Panel>
      <Panel className="query-results-panel" title="Results" subtitle={result ? `${result.command} · ${result.rowCount} row(s) · ${result.durationMs} ms` : "The panel updates only from a real gateway response."}>
        {result ? (
          <>
            <div className="sql-result-summary">
              <StatusBadge tone={result.readOnly ? "neutral" : "accent"}>{result.readOnly ? "Read only" : "Project role"}</StatusBadge>
              <span>Daily requests: {result.usage.requestsUsed}/{result.usage.dailyLimit} · {result.usage.remaining} remaining</span>
              <span>UTC day: {result.usage.periodStart}</span>
            </div>
            {result.columns.length > 0 ? (
              <div className="sql-result-table-wrap">
                <table className="sql-result-table">
                  <thead><tr>{result.columns.map((column) => <th key={column.name}>{column.name}</th>)}</tr></thead>
                  <tbody>
                    {result.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>{result.columns.map((column) => <td key={column.name}>{formatCell(row[column.name])}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
                {result.rowsTruncated ? <p className="panel-note">Response truncated to the gateway&apos;s row/size limit. Narrow the query to retrieve fewer rows.</p> : null}
              </div>
            ) : (
              <Notice tone="success" title={`Statement ${result.command} completed`}>
                PostgreSQL confirmed successful execution and reported {result.rowCount} affected row(s). This statement did not return a result set.
              </Notice>
            )}
          </>
        ) : (
          <EmptyState icon="table" title="No query result" description="Enter a statement and run it with an authenticated project membership. No rows or SQL outcomes are simulated." />
        )}
      </Panel>
    </>
  );
}

export function StoragePage() {
  const { selectedProject } = useWorkspace();
  return (
    <>
      <PageHeading eyebrow="DATA / OBJECT STORAGE" title="Storage" description="Manage project buckets and files when the DSK storage service is integrated." action={<Button icon="plus" disabled title="Storage API is not connected">New bucket</Button>} />
      <UnavailableNotice feature="Object storage" />
      <div className="metric-grid metric-grid-three">
        <MetricCard label="Buckets" value="—" detail="No storage endpoint" icon="harddrive" tone="yellow" />
        <MetricCard label="Objects" value="—" detail="No file inventory" icon="file" tone="teal" />
        <MetricCard label="Capacity" value="—" detail="No quota API" icon="layers" tone="blue" />
      </div>
      <Panel title="Buckets" subtitle={selectedProject ? `Project · ${selectedProject.name}` : "Select a project to scope storage"}>
        <EmptyState icon="harddrive" title="No buckets loaded" description="The current backend does not provide bucket, file, policy or quota endpoints. No demo files are shown." />
        <div className="capability-strip"><span><Icon name="shield" size={15} /> Access policies</span><span><Icon name="key" size={15} /> Signed access</span><span><Icon name="activity" size={15} /> Usage limits</span><StatusBadge tone="warning">Pending integration</StatusBadge></div>
      </Panel>
    </>
  );
}

export function RealtimePage() {
  const { selectedProject } = useWorkspace();
  return (
    <>
      <PageHeading eyebrow="PLATFORM / EVENT STREAMS" title="Realtime" description="Inspect authorized channels and event delivery once a realtime service is available." action={<Button icon="plus" disabled title="Realtime API is not connected">Create channel</Button>} />
      <UnavailableNotice feature="Realtime channels" />
      <div className="realtime-banner"><span className="realtime-pulse"><Icon name="radio" size={21} /></span><div><strong>Transport not connected</strong><span>{selectedProject ? `Project · ${selectedProject.name}` : "Select a project to scope channel configuration"}</span></div><StatusBadge tone="neutral">Offline</StatusBadge></div>
      <div className="feature-grid-two">
        <Panel title="Channels" subtitle="Subscribed channels from the server only."><EmptyState icon="radio" title="No channel inventory" description="There is no endpoint for listing, creating or authorizing channels yet." /></Panel>
        <Panel title="Event stream" subtitle="Live events are not simulated."><EmptyState icon="activity" title="Waiting for a realtime backend" description="When connected, authorized events and delivery status will appear here." /></Panel>
      </div>
      <Panel className="capability-strip-panel" title="Connection policy" subtitle="Realtime subscription security is not implemented in the console.">
        <div className="capability-strip"><span><Icon name="shield" size={15} /> Server-side auth required</span><span><Icon name="lock" size={15} /> Private channels by default</span><StatusBadge tone="warning">Not configured</StatusBadge></div>
      </Panel>
    </>
  );
}

export function FunctionsPage() {
  const { selectedProject } = useWorkspace();
  return (
    <>
      <PageHeading eyebrow="PLATFORM / COMPUTE" title="Functions" description="Deploy and observe backend functions when the execution platform and its APIs are available." action={<Button icon="plus" disabled title="Function deployment API is not connected">Deploy function</Button>} />
      <UnavailableNotice feature="Function deployment and logs" />
      <div className="feature-grid-two">
        <Panel title="Functions" subtitle={selectedProject ? `Project · ${selectedProject.name}` : "Select a project from the header"}>
          <EmptyState icon="code" title="No functions loaded" description="Function catalog, deployment and version controls are not connected. No sample deployments are shown." />
        </Panel>
        <Panel title="Execution logs" subtitle="Logs are not available until execution is connected.">
          <EmptyState icon="file" title="No log source" description="This panel will display real invocation logs once a backend returns them." />
        </Panel>
      </div>
      <Panel title="Webhooks" subtitle="Webhook creation and delivery status are pending backend integration.">
        <div className="integration-state"><span className="integration-state-icon"><Icon name="activity" size={17} /></span><div><strong>Webhook delivery</strong><small>Not connected · no events have been queued</small></div><StatusBadge tone="neutral">Unavailable</StatusBadge></div>
      </Panel>
    </>
  );
}

export function SettingsPage() {
  const { selectedProject, apiStatus, databaseStatus } = useWorkspace();
  return (
    <>
      <PageHeading eyebrow="WORKSPACE / CONFIGURATION" title="Settings" description="View project metadata and integration state. Secret values stay on the server and are never rendered here." />
      {!selectedProject ? <Notice tone="info" title="No project selected">Choose a project from the header to inspect available control-plane metadata.</Notice> : null}
      <div className="feature-grid-two">
        <Panel title="Project configuration" subtitle="Fields returned by the authenticated project API only.">
          {selectedProject ? (
            <div className="settings-list">
              <div><span>Project name</span><strong>{selectedProject.name}</strong></div>
              <div><span>Project slug</span><strong className="mono-text">{selectedProject.slug}</strong></div>
              <div><span>Project ID</span><strong className="mono-text">{selectedProject.id}</strong></div>
              <div><span>Lifecycle status</span><StatusBadge tone={selectedProject.status === "active" ? "success" : selectedProject.status === "failed" ? "danger" : "warning"}>{selectedProject.status}</StatusBadge></div>
              <div><span>Environment</span><strong className="text-muted">Not provided by current API</strong></div>
            </div>
          ) : <EmptyState icon="settings" title="Project metadata unavailable" description="The console will show real values after an authenticated project is selected." />}
        </Panel>
        <Panel title="API and keys" subtitle="This UI never reveals platform or administration credentials.">
          <div className="settings-list">
            <div><span>DSK API</span><StatusBadge tone={apiStatus === "online" ? "success" : apiStatus === "checking" ? "warning" : "danger"}>{apiStatus}</StatusBadge></div>
            <div><span>Control-plane database</span><StatusBadge tone={databaseStatus === "ready" ? "success" : databaseStatus === "checking" ? "warning" : "danger"}>{databaseStatus}</StatusBadge></div>
            <div><span>Public API key</span><strong className="text-muted">No key-management endpoint</strong></div>
            <div><span>Provisioner credential</span><strong className="text-muted">Server-side only · never returned</strong></div>
          </div>
          <p className="panel-note">Runtime database credentials are encrypted on the API server and are never returned to clients. SQL requests use the project&apos;s scoped DSK gateway.</p>
        </Panel>
      </div>
      <Panel title="Configuration actions" subtitle="Unsupported controls are disabled, not decorative actions that pretend to save.">
        <div className="disabled-actions"><Button variant="secondary" icon="settings" disabled>Edit project settings</Button><Button variant="secondary" icon="key" disabled>Rotate API key</Button><Button variant="secondary" icon="users" disabled>Manage members</Button><span>Pending backend endpoints</span></div>
      </Panel>
    </>
  );
}

export function MonitoringPage() {
  const { apiStatus, databaseStatus, session, request } = useWorkspace();
  const [logs, setLogs] = useState<Array<{
    id: string; level: "info" | "warning" | "error"; category: "technical" | "audit" | "operational";
    event: string; method: string; route: string; statusCode: number; durationMs: number;
    organizationId?: string | null; projectId?: string | null; errorCode?: string | null; createdAt: string;
  }>>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const apiTone = apiStatus === "online" ? "success" : apiStatus === "checking" ? "warning" : "danger";
  const databaseTone = databaseStatus === "ready" ? "success" : databaseStatus === "checking" ? "warning" : "danger";

  const refreshLogs = useCallback(async () => {
    if (!session) {
      setLogs([]);
      setLogsError("Connecte-toi pour consulter les journaux de ton compte.");
      return;
    }
    setLoadingLogs(true);
    setLogsError(null);
    try {
      const result = await request<{ items: typeof logs; count: number }>("/monitoring/logs?limit=200");
      setLogs(result.items);
    } catch (error) {
      setLogsError(error instanceof Error ? error.message : "Impossible de charger les journaux.");
    } finally {
      setLoadingLogs(false);
    }
  }, [request, session]);

  useEffect(() => { void refreshLogs(); }, [refreshLogs]);

  const visibleLogs = logs.filter((log) =>
    (levelFilter === "all" || log.level === levelFilter) &&
    (categoryFilter === "all" || log.category === categoryFilter) &&
    (projectFilter === "all" || log.projectId === projectFilter),
  );
  const projectIds = Array.from(new Set(logs.map((log) => log.projectId).filter((id): id is string => Boolean(id))));
  const formatLog = (log: (typeof logs)[number]) =>
    new Date(log.createdAt).toISOString() + " | " + log.level.toUpperCase() + " | " +
    log.category.toUpperCase() + " | " + log.event + " | " + log.method + " " + log.route +
    " | HTTP " + log.statusCode + " | " + log.durationMs + " ms" +
    (log.projectId ? " | project " + log.projectId : "") +
    (log.organizationId ? " | organization " + log.organizationId : "") +
    (log.errorCode ? " | error " + log.errorCode : "");

  const copyReport = async () => {
    const report = [
      "DSK DATABASE PLATFORM — JOURNAL DE SURVEILLANCE",
      "Généré le : " + new Date().toISOString(),
      "Événements affichés : " + visibleLogs.length,
      "",
      ...visibleLogs.map(formatLog),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(report);
      setCopyNotice("Rapport copié dans le presse-papiers.");
    } catch {
      setCopyNotice("Copie impossible dans ce navigateur. Vérifie l’autorisation du presse-papiers.");
    }
  };

  const copyLog = async (log: (typeof logs)[number]) => {
    try {
      await navigator.clipboard.writeText(formatLog(log));
      setCopyNotice("Événement copié.");
    } catch {
      setCopyNotice("Copie impossible dans ce navigateur.");
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="OPERATIONS / HEALTH"
        title="Surveillance"
        description="État des services et journal durable des requêtes et actions effectuées avec ton compte DSK."
        action={<div className="button-row">
          <Button variant="secondary" icon="activity" disabled={loadingLogs} onClick={() => void refreshLogs()}>
            {loadingLogs ? "Actualisation…" : "Actualiser"}
          </Button>
          <Button variant="primary" icon="file" disabled={!visibleLogs.length} onClick={() => void copyReport()}>
            Copier le rapport
          </Button>
        </div>}
      />
      <div className="feature-grid-two monitoring-grid">
        <Panel title="Diagnostic des services" subtitle="Contrôles de disponibilité en direct.">
          <div className="health-list monitoring-health">
            <HealthRow label="Processus API" value={apiStatus === "online" ? "Opérationnel" : apiStatus === "checking" ? "Vérification" : "Indisponible"} tone={apiTone} detail="GET /v1/health" />
            <HealthRow label="PostgreSQL de contrôle" value={databaseStatus === "ready" ? "Prêt" : databaseStatus === "checking" ? "Vérification" : "Indisponible"} tone={databaseTone} detail="GET /v1/health/ready" />
            <HealthRow label="Journal persistant" value={session ? "Connecté" : "Connexion requise"} tone={session ? "success" : "warning"} detail="GET /v1/monitoring/logs" />
          </div>
        </Panel>
        <Panel title="Journal des événements" subtitle="Événements conservés dans PostgreSQL de contrôle et limités à ton compte DSK.">
          <div className="button-row">
            <label className="field-label">Niveau
              <select value={levelFilter} onChange={(event) => setLevelFilter(event.target.value)}>
                <option value="all">Tous</option><option value="info">Information</option>
                <option value="warning">Avertissement</option><option value="error">Erreur</option>
              </select>
            </label>
            <label className="field-label">Type
              <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
                <option value="all">Tous</option><option value="technical">Technique</option>
                <option value="operational">Opérationnel</option><option value="audit">Audit</option>
              </select>
            </label>
            <label className="field-label">Projet
              <select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
                <option value="all">Tous les projets</option>
                {projectIds.map((projectId) => <option key={projectId} value={projectId}>{projectId.slice(0, 8)}</option>)}
              </select>
            </label>
          </div>
          {logsError ? <Notice tone="danger" title="Chargement des journaux impossible">{logsError}</Notice> : null}
          {copyNotice ? <p className="panel-note" role="status">{copyNotice}</p> : null}
          {loadingLogs ? (
            <div className="skeleton-list" aria-label="Chargement des journaux"><span /><span /><span /></div>
          ) : visibleLogs.length ? (
            <div className="project-list">
              {visibleLogs.map((log) => (
                <article className="project-row" key={log.id}>
                  <span className="project-symbol"><Icon name={log.level === "error" ? "alert" : log.level === "warning" ? "alert" : "activity"} size={17} /></span>
                  <div className="project-main-info">
                    <strong>{log.event}</strong>
                    <span className="project-slug">{new Date(log.createdAt).toLocaleString()} · {log.category === "audit" ? "Audit" : log.category === "operational" ? "Opérationnel" : "Technique"} · {log.method} {log.route}</span>
                    <span className="project-slug">HTTP {log.statusCode} · {log.durationMs} ms{log.errorCode ? " · " + log.errorCode : ""}</span>
                  </div>
                  <StatusBadge tone={log.level === "error" ? "danger" : log.level === "warning" ? "warning" : "success"}>{log.level}</StatusBadge>
                  <Button variant="secondary" icon="file" onClick={() => void copyLog(log)}>Copier</Button>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState icon="file" title={logs.length ? "Aucun événement pour ces filtres" : "Aucun événement enregistré"} description={logs.length ? "Modifie les filtres pour afficher d’autres événements." : "Les requêtes et actions de ton compte apparaîtront ici après leur enregistrement."} />
          )}
          <p className="panel-note">Aucun mot de passe, jeton, en-tête, corps de requête ou URL de connexion PostgreSQL n’est journalisé. Le rapport est copié, aucun fichier n’est exporté.</p>
        </Panel>
      </div>
      <SectionTitle title="Périmètre de surveillance" detail="Les événements affichés correspondent à l’activité authentifiée de ton compte. Les métriques avancées, alertes automatiques et diagnostics des bases clientes restent à connecter." />
    </>
  );
}
