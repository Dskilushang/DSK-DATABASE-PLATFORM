"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Icon } from "../../components/icons";
import { ApiError, useWorkspace, type DskIdentity } from "../../components/workspace-provider";
import { Button, EmptyState, Field, Notice, PageHeading, Panel, StatusBadge } from "../../components/ui";

export default function AuthenticationPage() {
  const {
    apiStatus,
    databaseStatus,
    session,
    request,
    signIn,
    signUp,
    signOut,
    signOutAll,
  } = useWorkspace();
  const [mode, setMode] = useState<"login" | "register" | "verify" | "recover" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [actionToken, setActionToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [identities, setIdentities] = useState<DskIdentity[]>([]);
  const [platformRole, setPlatformRole] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [linkEmail, setLinkEmail] = useState("");
  const [linkPassword, setLinkPassword] = useState("");
  const connected = apiStatus === "online" && databaseStatus === "ready";
  const requiresEmail = mode === "login" || mode === "register" || mode === "recover";
  const requiresToken = mode === "verify" || mode === "reset";
  const requiresPassword = mode === "login" || mode === "register" || mode === "verify" || mode === "reset";
  const authFormReady =
    (!requiresEmail || Boolean(email.trim())) &&
    (!requiresToken || Boolean(actionToken.trim())) &&
    (!requiresPassword || Boolean(password));

  const loadAccount = useCallback(async () => {
    if (!session) return;
    setProfileLoading(true);
    setError("");
    try {
      const [identityRows, access] = await Promise.all([
        request<DskIdentity[]>("/auth/identities"),
        request<{ userId: string; role: "owner" | "admin" | null }>("/platform/me"),
      ]);
      setIdentities(identityRows);
      setPlatformRole(access.role);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load account details.");
    } finally {
      setProfileLoading(false);
    }
  }, [request, session]);

  useEffect(() => {
    if (session) void loadAccount();
    else {
      setIdentities([]);
      setPlatformRole(null);
    }
  }, [session, loadAccount]);

  function switchMode(nextMode: typeof mode) {
    setMode(nextMode);
    setError("");
    setMessage("");
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "login") {
        await signIn(email, password);
        setMessage("Signed in. Your DSK session is active in this tab.");
      } else if (mode === "register") {
        await signUp(email, password);
        setPassword("");
        setMessage("If this address is eligible, DSK will send a one-time verification code. Enter it with the password you want to keep.");
        setMode("verify");
      } else if (mode === "verify") {
        await request<{ verified: true }>("/auth/email/verify", {
          method: "POST",
          body: JSON.stringify({ token: actionToken.trim(), password }),
        }, { anonymous: true });
        setPassword("");
        setActionToken("");
        setMessage("Email verified. You can now sign in with your native DSK account.");
        setMode("login");
      } else if (mode === "recover") {
        const response = await request<{ message: string }>("/auth/password-recovery", {
          method: "POST",
          body: JSON.stringify({ email }),
        }, { anonymous: true });
        setMessage(response.message);
      } else {
        await request<{ passwordReset: true }>("/auth/password-recovery/confirm", {
          method: "POST",
          body: JSON.stringify({ token: actionToken.trim(), newPassword: password }),
        }, { anonymous: true });
        setPassword("");
        setActionToken("");
        setMessage("Password reset. Existing DSK sessions have been revoked; sign in with the new password.");
        setMode("login");
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Authentication request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function linkNativeIdentity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request<DskIdentity>("/auth/identities/native", {
        method: "POST",
        body: JSON.stringify({ email: linkEmail, password: linkPassword }),
      });
      setLinkPassword("");
      setMessage("Native identity linked to this DSK account.");
      await loadAccount();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not link the native identity.");
    } finally {
      setBusy(false);
    }
  }

  async function unlinkIdentity(identity: DskIdentity) {
    const accepted = window.confirm(`Unlink ${identity.provider} identity${identity.email ? ` (${identity.email})` : ""}? The server will reject removal of your last usable sign-in method.`);
    if (!accepted) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request<void>(`/auth/identities/${identity.id}`, { method: "DELETE" });
      setMessage("Identity unlinked.");
      await loadAccount();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not unlink this identity.");
    } finally {
      setBusy(false);
    }
  }

  async function endSession(all: boolean) {
    setBusy(true);
    setError("");
    try {
      if (all) await signOutAll();
      else await signOut();
      setMessage(all ? "All native DSK sessions were revoked." : "This native DSK session was revoked.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not revoke the session.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="PLATFORM / IDENTITY & ACCESS"
        title="Authentication"
        description="Native DSK accounts work independently of Supabase. Session and identity controls call the DSK API when it is connected."
      />

      {apiStatus !== "online" ? (
        <Notice tone="warning" title="Authentication API unavailable">
          Connect the DSK API and control-plane database before submitting credentials. No token or password is sent while this state is shown.
        </Notice>
      ) : databaseStatus !== "ready" ? (
        <Notice tone="danger" title="Control-plane database not ready">
          The API is responding, but account operations are disabled until PostgreSQL readiness succeeds.
        </Notice>
      ) : null}
      {error ? <Notice tone="danger" title="Request failed">{error}</Notice> : null}
      {message ? <Notice tone="success" title="DSK response">{message}</Notice> : null}

      {session ? (
        <div className="auth-layout">
          <div className="auth-main-column">
            <Panel title="Signed-in account" subtitle="Identity is returned by the DSK API; the access token stays in memory and the refresh token is held in an HttpOnly cookie.">
              <div className="signed-in-card">
                <span className="account-avatar account-avatar-large">{session.user.email.slice(0, 1).toUpperCase()}</span>
                <div className="signed-in-copy">
                  <strong>{session.user.email}</strong>
                  <span className="mono-muted">{session.user.id}</span>
                </div>
                <StatusBadge tone="success">Email verified</StatusBadge>
              </div>
              <div className="session-meta-grid">
                <div><span>Provider</span><strong>Native DSK</strong></div>
                <div><span>Access token expires</span><strong>{new Date(session.accessTokenExpiresAt).toLocaleTimeString()}</strong></div>
                <div><span>Refresh token expires</span><strong>{new Date(session.refreshTokenExpiresAt).toLocaleDateString()}</strong></div>
              </div>
              <div className="button-row session-actions">
                <Button variant="secondary" disabled={busy || !connected} onClick={() => void endSession(false)}>Sign out this session</Button>
                <Button variant="danger" disabled={busy || !connected} onClick={() => void endSession(true)}>Revoke all DSK sessions</Button>
              </div>
            </Panel>

            <Panel title="Linked identities" subtitle="A verified identity is required for each sign-in method. Accounts are never merged by matching email alone." action={profileLoading ? <span className="inline-loading">Refreshing…</span> : undefined}>
              {identities.length ? (
                <div className="identity-list">
                  {identities.map((identity) => (
                    <div className="identity-row" key={identity.id}>
                      <span className={`identity-icon ${identity.provider === "native" ? "identity-native" : "identity-external"}`}>
                        <Icon name={identity.provider === "native" ? "key" : "shield"} size={17} />
                      </span>
                      <div className="identity-copy">
                        <strong>{identity.provider === "native" ? "Native DSK" : identity.provider}</strong>
                        <span>{identity.email ?? "No email supplied by provider"}</span>
                      </div>
                      <StatusBadge tone={identity.emailVerifiedAt ? "success" : "warning"}>
                        {identity.emailVerifiedAt ? "Verified" : "Unverified"}
                      </StatusBadge>
                      <Button variant="ghost" className="unlink-button" disabled={busy || !connected} onClick={() => void unlinkIdentity(identity)}>
                        Unlink
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon="key" title={profileLoading ? "Loading identities" : "No identity data loaded"} description={profileLoading ? "Waiting for the authenticated API response." : "The API did not return linked identities."} />
              )}
            </Panel>

            <Panel title="Add a native password" subtitle="Link a native DSK sign-in to the current account using the same verified email address.">
              <form className="inline-form" onSubmit={(event) => void linkNativeIdentity(event)}>
                <Field label="Verified account email" type="email" value={linkEmail} onChange={(event) => setLinkEmail(event.target.value)} autoComplete="email" required />
                <Field label="New native password" type="password" value={linkPassword} onChange={(event) => setLinkPassword(event.target.value)} minLength={12} maxLength={128} autoComplete="new-password" required hint="12–128 characters; never displayed or stored by the console." />
                <Button type="submit" icon="plus" disabled={!connected || busy}>Link native identity</Button>
              </form>
            </Panel>
          </div>

          <div className="auth-side-column">
            <Panel title="Platform role" subtitle="Read-only role lookup; this console does not grant permissions.">
              <div className="role-card">
                <span className="role-icon"><Icon name="shield" size={19} /></span>
                <div><strong>{platformRole ?? (profileLoading ? "Checking role…" : "No platform role")}</strong><span>DSK platform access</span></div>
                <StatusBadge tone={platformRole ? "success" : "neutral"}>{platformRole ? "Assigned" : "None"}</StatusBadge>
              </div>
              <p className="panel-note">Organization and project roles are enforced by the API. Role editing, invitations and user-directory endpoints are not implemented in this console.</p>
            </Panel>

            <Panel title="Session security" subtitle="Token handling in this preview.">
              <div className="security-note"><Icon name="lock" size={18} /><span>The access token stays in React memory. The refresh token is stored in a Secure, HttpOnly, SameSite cookie and is not readable by JavaScript.</span></div>
              <div className="security-note"><Icon name="clock" size={18} /><span>Reloading restores the session through the HttpOnly refresh cookie. The backend still enforces expiry and revocation.</span></div>
            </Panel>

            <Panel title="External identity" subtitle="Supabase is optional; native DSK sign-in does not call it.">
              <div className="integration-state"><span className="integration-state-icon"><Icon name="shield" size={17} /></span><div><strong>Supabase linking</strong><small>Provider-token entry UI is pending integration.</small></div><StatusBadge tone="warning">Not connected</StatusBadge></div>
            </Panel>
          </div>
        </div>
      ) : (
        <div className="auth-layout auth-layout-logged-out">
          <Panel className="auth-form-panel">
            {mode === "login" || mode === "register" ? (
              <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
                <button type="button" className={mode === "login" ? "auth-tab auth-tab-active" : "auth-tab"} role="tab" aria-selected={mode === "login"} onClick={() => switchMode("login")}>Sign in</button>
                <button type="button" className={mode === "register" ? "auth-tab auth-tab-active" : "auth-tab"} role="tab" aria-selected={mode === "register"} onClick={() => switchMode("register")}>Create account</button>
              </div>
            ) : (
              <div className="auth-mode-back"><button type="button" onClick={() => switchMode("login")}><Icon name="arrowRight" size={14} /> Back to sign in</button></div>
            )}
            <div className="auth-form-intro">
              <span className="auth-emblem"><Icon name={mode === "register" ? "key" : mode === "recover" || mode === "reset" ? "lock" : "shield"} size={20} /></span>
              <div>
                <h2>{mode === "login" ? "Welcome back" : mode === "register" ? "Create your DSK account" : mode === "verify" ? "Verify your email" : mode === "recover" ? "Recover your account" : "Reset your password"}</h2>
                <p>{mode === "login" ? "Sign in with your native DSK credentials." : mode === "register" ? "A verification code is required before this account can sign in." : mode === "verify" ? "Enter the one-time code from your email and confirm the password to use." : mode === "recover" ? "Request a one-time password-reset code. The response does not reveal whether an account exists." : "Use the one-time recovery code sent to your verified email."}</p>
              </div>
            </div>
            <form className="form-stack" onSubmit={(event) => void submitAuth(event)}>
              {requiresEmail ? (
                <Field label="Email address" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required disabled={!connected || busy} placeholder="you@company.com" />
              ) : null}
              {requiresToken ? (
                <Field label={mode === "verify" ? "Verification code" : "Recovery code"} type="text" value={actionToken} onChange={(event) => setActionToken(event.target.value.trim())} autoComplete="one-time-code" maxLength={50} pattern={mode === "verify" ? "dsk_vf_[A-Za-z0-9_-]{43}" : "dsk_pw_[A-Za-z0-9_-]{43}"} required disabled={!connected || busy} placeholder={mode === "verify" ? "dsk_vf_…" : "dsk_pw_…"} hint="The code is single-use and expires after 30 minutes." />
              ) : null}
              {requiresPassword ? (
                <Field label={mode === "reset" ? "New password" : mode === "verify" ? "Confirmed password" : "Password"} type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={12} maxLength={128} required disabled={!connected || busy} placeholder="12–128 characters" {...(mode === "register" || mode === "verify" || mode === "reset" ? { hint: "Passwords are sent to the DSK API and are never stored in browser storage." } : {})} />
              ) : null}
              <Button type="submit" className="auth-submit" icon={mode === "login" ? "arrowRight" : mode === "register" ? "plus" : mode === "verify" ? "check" : mode === "recover" ? "arrowRight" : "key"} disabled={!connected || busy || !authFormReady}>
                {busy ? "Contacting DSK API…" : mode === "login" ? "Sign in with DSK" : mode === "register" ? "Create DSK account" : mode === "verify" ? "Verify email" : mode === "recover" ? "Request recovery code" : "Reset password"}
              </Button>
            </form>
            {mode === "login" ? (
              <div className="auth-help-links"><button type="button" onClick={() => switchMode("recover")}>Forgot password?</button><span>·</span><button type="button" onClick={() => switchMode("verify")}>Enter verification code</button></div>
            ) : mode === "register" ? (
              <div className="auth-help-links"><button type="button" onClick={() => switchMode("verify")}>Already received a verification code?</button></div>
            ) : mode === "recover" ? (
              <div className="auth-help-links"><button type="button" onClick={() => switchMode("reset")}>Have a recovery code?</button></div>
            ) : null}
            <p className="auth-form-footnote"><Icon name="lock" size={14} /> Secrets are sent only to the same-origin DSK API proxy.</p>
          </Panel>

          <Panel className="auth-info-panel" title="Native identity, DSK-owned" subtitle="Supabase Auth is an optional adapter—not a dependency for native accounts.">
            <div className="auth-feature-list">
              <div><span><Icon name="key" size={17} /></span><p><strong>Opaque DSK sessions</strong><small>Short-lived access tokens and rotating refresh tokens.</small></p></div>
              <div><span><Icon name="shield" size={17} /></span><p><strong>Verified sign-in</strong><small>Email confirmation and server-side authorization.</small></p></div>
              <div><span><Icon name="lock" size={17} /></span><p><strong>Private by default</strong><small>Passwords are never stored in browser storage.</small></p></div>
            </div>
            <div className="provider-strip"><span className="provider-mark">D</span><span>DSK Native</span><span className="provider-divider" /><span className="provider-muted">Supabase · optional</span></div>
            <p className="panel-note">If the API is offline or PostgreSQL is not ready, this form stays disabled. The console does not fake a successful sign-in.</p>
          </Panel>
        </div>
      )}
    </>
  );
}
