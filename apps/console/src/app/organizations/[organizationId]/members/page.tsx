"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ApiError, useWorkspace, type OrganizationSummary } from "../../../../components/workspace-provider";
import { EmptyState, Notice, PageHeading, Panel, StatusBadge } from "../../../../components/ui";
import { Icon } from "../../../../components/icons";
import styles from "./page.module.css";

type OrganizationMember = {
  userId: string;
  email: string | null;
  role: "owner" | "admin" | "member";
  createdAt: string;
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function roleLabel(role: OrganizationMember["role"]): string {
  if (role === "owner") return "Owner";
  if (role === "admin") return "Admin";
  return "Member";
}

export default function OrganizationMembersPage() {
  const params = useParams<{ organizationId: string }>();
  const organizationId = params.organizationId;
  const { apiStatus, databaseStatus, session, request } = useWorkspace();
  const [organization, setOrganization] = useState<OrganizationSummary | null>(null);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let active = true;

    if (!session || apiStatus !== "online" || databaseStatus !== "ready") {
      setOrganization(null);
      setMembers([]);
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);
    setError("");
    void (async () => {
      try {
        const organizations = await request<OrganizationSummary[]>("/organizations");
        const current = organizations.find((item) => item.id === organizationId) ?? null;
        if (!current) {
          if (active) {
            setOrganization(null);
            setMembers([]);
            setError("This organization is not available to the current DSK account.");
          }
          return;
        }
        if (active) setOrganization(current);
        if (current.role !== "owner" && current.role !== "admin") {
          if (active) {
            setMembers([]);
            setError("Only organization owners and admins can view the member directory.");
          }
          return;
        }
        const rows = await request<OrganizationMember[]>(`/organizations/${organizationId}/members`);
        if (active) setMembers(rows);
      } catch (caught) {
        if (!active) return;
        setMembers([]);
        setError(
          caught instanceof ApiError && caught.status === 403
            ? "Only organization owners and admins can view the member directory."
            : caught instanceof Error
              ? caught.message
              : "The organization member directory could not be loaded.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [apiStatus, databaseStatus, organizationId, request, session]);

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return members;
    return members.filter((member) =>
      [member.email ?? "", member.role, member.userId].some((value) =>
        value.toLowerCase().includes(query),
      ),
    );
  }, [members, search]);

  const ownerCount = members.filter((member) => member.role === "owner").length;
  const adminCount = members.filter((member) => member.role === "admin").length;

  return (
    <>
      <PageHeading
        eyebrow="WORKSPACE / ORGANIZATION"
        title="Members"
        description={organization
          ? `Manage visibility of the people who belong to ${organization.name}. Role changes and invitations are not yet available.`
          : "Review the people who belong to an organization you administer."}
        action={
          <Link className="button button-secondary" href="/projects">
            <Icon name="arrowRight" size={15} />
            Back to projects
          </Link>
        }
      />

      {!session ? (
        <Notice tone="info" title="Sign in required">
          Organization membership is private. <Link className="inline-link" href="/auth">Sign in with DSK</Link> to continue.
        </Notice>
      ) : apiStatus !== "online" ? (
        <Notice tone="warning" title="API unavailable">
          The member directory needs an active connection to the DSK API.
        </Notice>
      ) : databaseStatus !== "ready" ? (
        <Notice tone="danger" title="Control-plane database unavailable">
          Membership data cannot be loaded until PostgreSQL readiness is restored.
        </Notice>
      ) : error ? (
        <Notice tone="danger" title="Member directory unavailable">{error}</Notice>
      ) : null}

      <div className={styles.summaryGrid}>
        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Total members</span>
          <strong>{loading ? "—" : members.length}</strong>
          <span className={styles.summaryHint}>Current organization</span>
        </article>
        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Owners</span>
          <strong>{loading ? "—" : ownerCount}</strong>
          <span className={styles.summaryHint}>Organization ownership</span>
        </article>
        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Administrators</span>
          <strong>{loading ? "—" : adminCount}</strong>
          <span className={styles.summaryHint}>Administrative access</span>
        </article>
      </div>

      <Panel
        className={styles.directoryPanel ?? ""}
        title="Organization directory"
        subtitle={organization ? `${organization.name} · ${organization.slug}` : "Verified account identities only"}
        action={loading
          ? <span className={styles.loadingLabel}>Loading…</span>
          : <StatusBadge tone={error ? "warning" : "success"}>{error ? "Unavailable" : "Live API data"}</StatusBadge>}
      >
        <div className={styles.directoryToolbar}>
          <label className={styles.searchField}>
            <Icon name="search" size={16} />
            <span className={styles.srOnly}>Search members</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search email, role or user ID"
              disabled={loading || Boolean(error)}
            />
          </label>
          <span className={styles.resultCount}>
            {loading ? " " : `${filteredMembers.length} of ${members.length} members`}
          </span>
        </div>

        {!session || apiStatus !== "online" || databaseStatus !== "ready" || error ? (
          <EmptyState icon="users" title="Directory not available" description="Connect to the DSK API with an owner or admin account to view organization members." />
        ) : loading ? (
          <div className={styles.loadingRows} aria-label="Loading members">
            <span /><span /><span />
          </div>
        ) : filteredMembers.length ? (
          <div className={styles.memberList}>
            <div className={styles.memberHeader}>
              <span>Member</span>
              <span>Role</span>
              <span>Joined</span>
            </div>
            {filteredMembers.map((member) => (
              <article className={styles.memberRow} key={member.userId}>
                <div className={styles.memberIdentity}>
                  <span className={styles.memberAvatar} aria-hidden="true">
                    {(member.email?.slice(0, 1) ?? "U").toUpperCase()}
                  </span>
                  <span className={styles.memberText}>
                    <strong>{member.email ?? "No verified email"}</strong>
                    <small>{member.email ? "Verified identity" : "Email not available"}</small>
                  </span>
                </div>
                <div className={styles.memberRole}>
                  <span className={`${styles.rolePill} ${styles[`role_${member.role}`]}`}>
                    {roleLabel(member.role)}
                  </span>
                </div>
                <time className={styles.memberDate} dateTime={member.createdAt}>
                  {formatDate(member.createdAt)}
                </time>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState
            icon="users"
            title={search ? "No matching members" : "No members returned"}
            description={search ? "Try another email address or role." : "The API returned an empty organization directory."}
          />
        )}
        <div className={styles.directoryFootnote}>
          <Icon name="shield" size={14} />
          <span>Only owners and admins can read this directory. Unverified email addresses are never displayed.</span>
        </div>
      </Panel>

      <div className={styles.capabilityNote}>
        <div>
          <strong>Invitations and role changes are next.</strong>
          <p>This page currently provides a protected, read-only member directory. The API does not yet expose invitation, removal or role-update operations, so those controls are intentionally absent.</p>
        </div>
        <StatusBadge tone="neutral">Read only</StatusBadge>
      </div>
    </>
  );
}
