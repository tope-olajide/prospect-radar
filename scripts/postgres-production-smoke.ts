type CheckStatus = "passed" | "failed" | "unverified";

type SmokeCheck = {
  id: string;
  status: CheckStatus;
  detail: string;
};

type SmokeReport = {
  baseUrl: string;
  ok: boolean;
  checkedAt: string;
  checks: SmokeCheck[];
};

const SESSION_COOKIE = "pr_pg_session";
const CSRF_COOKIE = "pr_pg_csrf";

class CookieJar {
  private values = new Map<string, string>();

  update(response: Response): void {
    const headers =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [];
    for (const header of headers) {
      const [pair, ...attributes] = header.split(";");
      const index = pair.indexOf("=");
      if (index <= 0) continue;
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = attributes.some((attr) => {
        const [key, raw] = attr.trim().split("=");
        return key.toLowerCase() === "max-age" && Number(raw) <= 0;
      });
      if (expired || value === "") this.values.delete(name);
      else this.values.set(name, value);
    }
  }

  header(): string | undefined {
    if (this.values.size === 0) return undefined;
    return [...this.values.entries()].map(([name, value]) => name + "=" + value).join("; ");
  }

  get(name: string): string | undefined {
    return this.values.get(name);
  }
}

class SessionClient {
  private jar = new CookieJar();
  private csrfToken: string | null = null;

  constructor(private baseUrl: string) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      Origin: new URL(this.baseUrl).origin,
      ...extra,
    };
    const cookie = this.jar.header();
    if (cookie) headers.Cookie = cookie;
    if (this.csrfToken && !("x-csrf-token" in extra)) {
      headers["x-csrf-token"] = this.csrfToken;
    }
    return headers;
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(new URL(path, this.baseUrl), {
      ...init,
      redirect: "manual",
      headers: this.headers((init.headers as Record<string, string> | undefined) ?? {}),
    });
    this.jar.update(response);
    return response;
  }

  async refreshCsrf(): Promise<string> {
    const response = await this.request("/api/stage/auth/csrf");
    if (!response.ok) throw new Error("csrf endpoint returned " + response.status);
    const body = (await response.json()) as { csrfToken?: string };
    if (!body.csrfToken) throw new Error("csrf token missing from response");
    this.csrfToken = body.csrfToken;
    return body.csrfToken;
  }

  async login(identifier: string, password: string): Promise<void> {
    const csrf = await this.refreshCsrf();
    const response = await this.request("/api/stage/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": csrf },
      body: JSON.stringify({ identifier, password, csrfToken: csrf }),
    });
    if (!response.ok) throw new Error("login returned " + response.status);
    if (!this.jar.get(SESSION_COOKIE)) throw new Error("session cookie not set by login");
    this.csrfToken = null;
    await this.refreshCsrf();
  }

  async json<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
    const response = await this.request(path, init);
    const body = (await response.json().catch(() => null)) as T;
    return { status: response.status, body };
  }
}

function env(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

function record(checks: SmokeCheck[], id: string, status: CheckStatus, detail: string): void {
  checks.push({ id, status, detail });
}

async function checkHealth(baseUrl: string, checks: SmokeCheck[]): Promise<void> {
  try {
    const response = await fetch(new URL("/api/health", baseUrl), { redirect: "manual" });
    const body = (await response.json().catch(() => null)) as
      | { status?: string; checks?: Record<string, string> }
      | null;
    const database = body?.checks?.database;
    const app = body?.checks?.app;
    if (response.status === 503 || body?.status === "unhealthy") {
      record(
        checks,
        "health",
        "failed",
        "health status " + (body?.status ?? "unknown") + " (HTTP " + response.status + ")",
      );
      return;
    }
    if (response.status !== 200 || app !== "ok" || database !== "ok") {
      record(checks, "health", "failed", "health HTTP " + response.status + " app=" + app + " database=" + database);
      return;
    }
    record(
      checks,
      "health",
      "passed",
      "status " +
        (body?.status ?? "unknown") +
        "; worker=" +
        (body?.checks?.worker ?? "unknown") +
        "; queue=" +
        (body?.checks?.queue ?? "unknown"),
    );
  } catch {
    record(checks, "health", "failed", "health endpoint unreachable");
  }
}

async function checkSignupGate(baseUrl: string, checks: SmokeCheck[]): Promise<void> {
  try {
    const response = await fetch(new URL("/api/stage/auth/signup", baseUrl), {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        Origin: new URL(baseUrl).origin,
      },
      body: JSON.stringify({ email: "smoke-disabled@example.test", password: "Not-A-Real-Password-42" }),
    });
    if (response.status === 404) {
      record(checks, "signup_gate", "passed", "public signup endpoint is disabled (HTTP 404)");
    } else {
      record(checks, "signup_gate", "failed", "public signup endpoint returned HTTP " + response.status);
    }
  } catch {
    record(checks, "signup_gate", "failed", "signup gate probe failed");
  }
}

async function checkUnauthenticated(baseUrl: string, checks: SmokeCheck[]): Promise<void> {
  try {
    const response = await fetch(new URL("/api/stage/workspace", baseUrl), { redirect: "manual" });
    record(
      checks,
      "unauthenticated_denied",
      response.status === 401 ? "passed" : "failed",
      "workspace without session returned HTTP " + response.status,
    );
  } catch {
    record(checks, "unauthenticated_denied", "failed", "workspace probe failed");
  }
}

async function run(): Promise<SmokeReport> {
  const baseUrl = env("POSTGRES_SMOKE_BASE_URL") ?? env("SMOKE_BASE_URL");
  if (!baseUrl) throw new Error("Set POSTGRES_SMOKE_BASE_URL to the deployed application URL");
  new URL(baseUrl);
  const checks: SmokeCheck[] = [];

  await checkHealth(baseUrl, checks);
  await checkSignupGate(baseUrl, checks);
  await checkUnauthenticated(baseUrl, checks);

  const aId = env("POSTGRES_SMOKE_A_IDENTIFIER");
  const aPassword = env("POSTGRES_SMOKE_A_PASSWORD");
  const bId = env("POSTGRES_SMOKE_B_IDENTIFIER");
  const bPassword = env("POSTGRES_SMOKE_B_PASSWORD");

  if (!aId || !aPassword || !bId || !bPassword) {
    record(
      checks,
      "authenticated_smoke",
      "unverified",
      "POSTGRES_SMOKE_A/B_IDENTIFIER and POSTGRES_SMOKE_A/B_PASSWORD are required for session checks",
    );
    return { baseUrl, ok: !checks.some((c) => c.status === "failed"), checkedAt: new Date().toISOString(), checks };
  }

  const a = new SessionClient(baseUrl);
  const b = new SessionClient(baseUrl);
  let aWorkspaceId: string | null = null;
  let bWorkspaceId: string | null = null;
  try {
    await a.login(aId, aPassword);
    await b.login(bId, bPassword);
    const aw = await a.json<{ workspace?: { id: string } }>("/api/stage/workspace");
    const bw = await b.json<{ workspace?: { id: string } }>("/api/stage/workspace");
    aWorkspaceId = aw.body?.workspace?.id ?? null;
    bWorkspaceId = bw.body?.workspace?.id ?? null;
    if (aw.status === 200 && bw.status === 200 && aWorkspaceId && bWorkspaceId) {
      record(checks, "owner_sign_in", "passed", "both existing owners authenticated and loaded a workspace");
    } else {
      record(
        checks,
        "owner_sign_in",
        "failed",
        "workspace load A=" + aw.status + " B=" + bw.status,
      );
    }
  } catch (error) {
    record(
      checks,
      "owner_sign_in",
      "failed",
      error instanceof Error ? error.message : "owner sign-in failed",
    );
  }

  if (aWorkspaceId && bWorkspaceId) {
    record(
      checks,
      "ab_workspace_separation",
      aWorkspaceId !== bWorkspaceId ? "passed" : "failed",
      aWorkspaceId !== bWorkspaceId
        ? "A and B sessions resolve to different workspaces"
        : "A and B sessions resolved to the same workspace",
    );
    try {
      const forged = await a.json<{ error?: string }>("/api/stage/tracks/career", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          active: false,
          activationConfirmed: false,
          preferences: { targetRoles: [] },
          scoringWeights: {},
          workspaceId: bWorkspaceId,
        }),
      });
      record(
        checks,
        "cross_tenant_payload_denied",
        forged.status === 422 ? "passed" : "failed",
        "forged workspaceId payload returned HTTP " + forged.status,
      );
    } catch {
      record(checks, "cross_tenant_payload_denied", "failed", "cross-tenant payload probe failed");
    }
  } else {
    record(checks, "ab_workspace_separation", "failed", "workspace ids unavailable");
  }

  try {
    const jobs = await a.json<{ flags?: Record<string, boolean> }>("/api/stage/jobs");
    const flags = jobs.body?.flags;
    if (jobs.status === 200 && flags && typeof flags.workerEnabled === "boolean") {
      record(
        checks,
        "feature_flags",
        "passed",
        "workerEnabled=" +
          flags.workerEnabled +
          " discoveryEnabled=" +
          flags.discoveryEnabled +
          " scheduledDiscoveryEnabled=" +
          flags.scheduledDiscoveryEnabled,
      );
    } else {
      record(checks, "feature_flags", "failed", "jobs feature flags unavailable (HTTP " + jobs.status + ")");
    }
  } catch {
    record(checks, "feature_flags", "failed", "feature flag probe failed");
  }

  if (process.argv.includes("--job-tick")) {
    try {
      const tick = await a.json<{ tick?: { outcome?: string } }>("/api/stage/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "run-tick" }),
      });
      if (tick.status === 200 && tick.body?.tick?.outcome) {
        record(checks, "job_processing", "passed", "tenant-scoped tick outcome=" + tick.body.tick.outcome);
      } else {
        record(checks, "job_processing", "failed", "tenant tick returned HTTP " + tick.status);
      }
    } catch {
      record(checks, "job_processing", "failed", "job tick probe failed");
    }
  } else {
    record(
      checks,
      "job_processing",
      "unverified",
      "pass --job-tick to run an explicit tenant-scoped worker tick after approval",
    );
  }

  return {
    baseUrl,
    ok: !checks.some((c) => c.status === "failed"),
    checkedAt: new Date().toISOString(),
    checks,
  };
}

run()
  .then((report) => {
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  })
  .catch((error) => {
    console.error(
      "Production smoke failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    process.exit(1);
  });
