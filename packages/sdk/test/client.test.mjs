import assert from "node:assert/strict";
import test from "node:test";
import { DskApiError, DskClient } from "../dist/index.js";

const firstSession = {
  user: { id: "user-one", email: "one@example.test", emailVerifiedAt: "2026-12-20T00:00:00.000Z" },
  tokenType: "Bearer",
  accessToken: "first-access",
  accessTokenExpiresAt: "2026-12-20T00:10:00.000Z",
  refreshToken: "first-refresh",
  refreshTokenExpiresAt: "2026-12-21T00:00:00.000Z",
};

const secondSession = {
  ...firstSession,
  accessToken: "second-access",
  refreshToken: "second-refresh",
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("authenticates and retries a project SQL request after single-use refresh", async () => {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, init });
    if (url.endsWith("/auth/login")) return jsonResponse(firstSession);
    if (url.endsWith("/auth/refresh")) return jsonResponse(secondSession);
    if (url.endsWith("/database/query")) {
      if (init.headers.get("Authorization") === "Bearer first-access") {
        return jsonResponse({ message: "expired" }, 401);
      }
      return jsonResponse({
        projectId: "project-one",
        command: "SELECT",
        rowCount: 1,
        columns: [{ name: "id", dataTypeId: 23 }],
        rows: [{ id: 7 }],
        rowsTruncated: false,
        readOnly: true,
        durationMs: 1,
        usage: { periodStart: "2026-12-20", requestsUsed: 1, dailyLimit: 1_000, remaining: 999 },
      });
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const client = new DskClient({ baseUrl: "/api/v1/", fetch });
  await client.login("one@example.test", "a long password");
  const result = await client.executeSql(
    "org-one",
    "project-one",
    "SELECT $1",
    ["value'; DROP TABLE projects; --"],
  );

  assert.equal(result.rows[0].id, 7);
  assert.equal(client.session.accessToken, "second-access");
  assert.equal(requests[0].url, "/api/v1/auth/login");
  assert.equal(requests[0].init.headers.get("Content-Type"), "application/json");
  assert.equal(requests[1].init.headers.get("Authorization"), "Bearer first-access");
  assert.equal(requests[2].url, "/api/v1/auth/refresh");
  assert.deepEqual(JSON.parse(requests[2].init.body), { refreshToken: "first-refresh" });
  assert.equal(requests[3].init.headers.get("Authorization"), "Bearer second-access");
  assert.deepEqual(JSON.parse(requests[3].init.body), {
    sql: "SELECT $1",
    parameters: ["value'; DROP TABLE projects; --"],
  });
});

test("coalesces concurrent refreshes to avoid rotating a one-time token twice", async () => {
  let refreshRequests = 0;
  const fetch = async (url, init) => {
    if (url.endsWith("/auth/login")) return jsonResponse(firstSession);
    if (url.endsWith("/auth/refresh")) {
      refreshRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return jsonResponse(secondSession);
    }
    if (url.endsWith("/organizations")) {
      if (init.headers.get("Authorization") === "Bearer first-access") {
        return jsonResponse({ message: "expired" }, 401);
      }
      return jsonResponse([]);
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const client = new DskClient({ baseUrl: "https://api.example.test/v1", fetch });
  await client.login("one@example.test", "a long password");
  const [first, second] = await Promise.all([
    client.listOrganizations(),
    client.listOrganizations(),
  ]);

  assert.deepEqual(first, []);
  assert.deepEqual(second, []);
  assert.equal(refreshRequests, 1);
  assert.equal(client.session.accessToken, "second-access");
});

test("reuses a refreshed session for a late 401 from an older access token", async () => {
  let refreshRequests = 0;
  let staleAccessRequests = 0;
  const fetch = async (url, init) => {
    if (url.endsWith("/auth/login")) return jsonResponse(firstSession);
    if (url.endsWith("/auth/refresh")) {
      refreshRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return jsonResponse(secondSession);
    }
    if (url.endsWith("/organizations")) {
      if (init.headers.get("Authorization") === "Bearer first-access") {
        staleAccessRequests += 1;
        if (staleAccessRequests > 1) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return jsonResponse({ message: "expired" }, 401);
      }
      return jsonResponse([]);
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const client = new DskClient({ baseUrl: "https://api.example.test/v1", fetch });
  await client.login("one@example.test", "a long password");
  const [first, second] = await Promise.all([
    client.listOrganizations(),
    client.listOrganizations(),
  ]);

  assert.deepEqual(first, []);
  assert.deepEqual(second, []);
  assert.equal(refreshRequests, 1);
  assert.equal(client.session.accessToken, "second-access");
});

test("deletes a project database through the authenticated lifecycle endpoint", async () => {
  let captured;
  const client = new DskClient({
    baseUrl: "https://api.example.test/v1",
    fetch: async (url, init) => {
      captured = { url, init };
      return jsonResponse({
        projectId: "project-one",
        deleted: true,
        projectStatus: "pending",
      });
    },
  });
  client.setSession(firstSession);

  const result = await client.deleteDatabase("org-one", "project-one");

  assert.deepEqual(result, {
    projectId: "project-one",
    deleted: true,
    projectStatus: "pending",
  });
  assert.equal(
    captured.url,
    "https://api.example.test/v1/organizations/org-one/projects/project-one/database",
  );
  assert.equal(captured.init.method, "DELETE");
  assert.equal(captured.init.headers.get("Authorization"), "Bearer first-access");
});

test("surfaces API status and message without hiding authorization failures", async () => {
  const client = new DskClient({
    baseUrl: "https://api.example.test/v1",
    fetch: async () => jsonResponse({ message: "Project not found" }, 404),
  });

  await assert.rejects(
    client.listOrganizations(),
    (error) => error instanceof DskApiError && error.status === 404 && error.message === "Project not found",
  );
});

test("requires an explicit, safe API base URL", () => {
  assert.throws(() => new DskClient({ baseUrl: "" }), /requires an API baseUrl/);
  assert.throws(() => new DskClient({ baseUrl: "localhost:4000" }), /HTTP\(S\) URL or same-origin path/);
  assert.throws(() => new DskClient({ baseUrl: "http://api.example.test/v1" }), /requires HTTPS/);
  assert.throws(() => new DskClient({ baseUrl: "//api.example.test/v1" }), /same-origin path/);
});
