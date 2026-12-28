import service from "../../../../../service.mjs";

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

function fallbackApiOrigin(): URL {
  const configuredOrigin =
    process.env.DSK_API_PROXY_ORIGIN ??
    (process.env.NODE_ENV === "development"
      ? "http://127.0.0.1:4000"
      : undefined);
  if (!configuredOrigin) {
    throw new Error(
      "The Prisma Composer API dependency is unavailable and DSK_API_PROXY_ORIGIN is not configured",
    );
  }

  const origin = new URL(configuredOrigin);
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  ) {
    throw new Error(
      "DSK_API_PROXY_ORIGIN must be an HTTP(S) origin without credentials or a path",
    );
  }
  return origin;
}

async function proxy(request: Request, context: RouteContext): Promise<Response> {
  const { path = [] } = await context.params;
  const incomingUrl = new URL(request.url);
  const suffix = path.map(encodeURIComponent).join("/");
  const apiPath = `/v1${suffix ? `/${suffix}` : ""}${incomingUrl.search}`;
  const headers = new Headers(request.headers);
  for (const header of ["connection", "content-length", "host", "transfer-encoding"]) {
    headers.delete(header);
  }

  const body =
    request.method === "GET" || request.method === "HEAD"
      ? undefined
      : await request.arrayBuffer();
  const init: RequestInit = {
    method: request.method,
    headers,
    cache: "no-store",
    redirect: "manual",
    signal: request.signal,
    ...(body === undefined ? {} : { body }),
  };

  type ApiDependency = ReturnType<typeof service.load>["api"];
  let api: ApiDependency;
  try {
    api = service.load().api;
  } catch (error) {
    // A regular Next.js dev server has no Composer service context; production
    // Composer requests must use the typed API dependency above.
    if (
      process.env.NODE_ENV !== "development" &&
      process.env.DSK_API_PROXY_ORIGIN === undefined
    ) {
      throw error;
    }
    return fetch(new URL(apiPath, fallbackApiOrigin()), init);
  }
  return api.fetch(apiPath, init);
}

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const GET = proxy;
export const HEAD = proxy;
export const OPTIONS = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
