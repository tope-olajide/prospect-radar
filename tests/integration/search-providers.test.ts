import { describe, expect, it, vi } from "vitest";
import { exaAdapterFactory } from "@/integrations/exa";
import { serpApiAdapterFactory } from "@/integrations/serpapi";
import { createGatewaySend } from "@/integrations/provider-http";
import { fetchPublicBoard } from "@/integrations/job-boards";
import { ProviderError, type BudgetGuard, type GatewaySend } from "@/integrations/provider-types";
import type { DiscoveredConnector } from "@/integrations/gateway";

const publicResolve = async () => [{ address: "93.184.216.34", family: 4 as const }];

function connector(name: string, operations: string[]): DiscoveredConnector & { baseUrl: string } {
  return {
    provider: name,
    name,
    state: "connected",
    baseUrl: "https://gateway.internal/connectors/exa",
    allowedOperations: operations,
    reason: null,
  } as unknown as DiscoveredConnector & { baseUrl: string };
}

function budget(): BudgetGuard & { reserve: ReturnType<typeof vi.fn>; reconcile: ReturnType<typeof vi.fn> } {
  const reserve = vi.fn(async () => undefined);
  const reconcile = vi.fn(async () => undefined);
  return { reserve, reconcile };
}

describe("search providers", () => {
  it("maps only source-backed Exa results and never fabricates a missing URL", async () => {
    const guard = budget();
    const send: GatewaySend = vi.fn(async () => ({
      results: [
        { id: "e1", title: "Platform Engineer", url: "https://jobs.example/e1", text: "Maintains the platform." },
        { title: "Unsafe", url: "http://127.0.0.1/private" },
        { title: "Missing link" },
      ],
    }));
    const adapter = exaAdapterFactory({ available: true, send, budget: guard })!;
    const results = await adapter.search("platform engineer", { maxResults: 5 });
    expect(results).toEqual([
      {
        id: "e1",
        title: "Platform Engineer",
        url: "https://jobs.example/e1",
        excerpt: "Maintains the platform.",
        publishedAt: null,
        provider: "exa",
      },
    ]);
    expect(guard.reserve).toHaveBeenCalledWith(expect.any(String), "search", 1);
    expect(guard.reconcile).toHaveBeenCalledWith(expect.any(String), 1);
    expect(exaAdapterFactory({ available: false, send })).toBeNull();
  });

  it("keeps uncertain usage reserved when a provider call fails", async () => {
    const guard = budget();
    const send: GatewaySend = vi.fn(async () => {
      throw new ProviderError("TIMEOUT", "The provider did not respond in time.");
    });
    const adapter = exaAdapterFactory({ available: true, send, budget: guard })!;
    await expect(adapter.fetchContent("https://jobs.example/e1")).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(guard.reconcile).toHaveBeenCalledWith(expect.any(String), null);
  });

  it("maps SerpApi Google Jobs and redacts credentials from URLs", async () => {
    const guard = budget();
    const send: GatewaySend = vi.fn(async () => ({
      jobs_results: [
        {
          job_id: "j1",
          title: "Security Engineer",
          company_name: "Example Co",
          location: "Remote",
          description: "Build secure systems.",
          link: "https://jobs.example/j1",
          apply_options: [{ link: "https://apply.example/j1" }],
        },
      ],
    }));
    const adapter = serpApiAdapterFactory({ available: true, send, budget: guard })!;
    const jobs = await adapter.search("security engineer", { pages: 2 });
    expect(jobs).toEqual([
      {
        id: "j1",
        title: "Security Engineer",
        link: "https://apply.example/j1",
        applicationLink: "https://apply.example/j1",
        company: "Example Co",
        location: "Remote",
        snippet: "Build secure systems.",
        postedAt: null,
        provider: "serpapi",
      },
    ]);
    expect(guard.reserve).toHaveBeenCalledTimes(1);
    expect(adapter.redactCredentials("https://serpapi.example/search?api_key=SECRET&q=dev")).not.toContain(
      "SECRET",
    );
  });

  it("rejects invalid gateway JSON and unauthorized operations", async () => {
    const invalid: typeof fetch = async () => new Response("not json", { status: 200 });
    const send = createGatewaySend(connector("exa", ["search"]), invalid);
    await expect(send({ operation: "search", method: "POST", path: "search", body: {} })).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    await expect(send({ operation: "contents", method: "POST", path: "contents" })).rejects.toMatchObject({
      code: "OPERATION_NOT_ALLOWED",
    });
  });

  it("reads published Greenhouse and Lever records through the safe transport", async () => {
    const greenhouse = await fetchPublicBoard({
      board: "greenhouse",
      token: "example",
      query: "engineer",
      resolve: publicResolve,
      now: () => new Date("2026-01-02T00:00:00.000Z"),
      transport: async (request) => {
        expect(request.url.host).toBe("boards-api.greenhouse.io");
        expect(request.headers.Authorization).toBeUndefined();
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            jobs: [
              {
                id: 7,
                title: "Platform Engineer",
                absolute_url: "https://boards.example/jobs/7",
                location: { name: "Remote" },
                content: "<p>Build reliable systems.</p>",
                updated_at: "2026-01-01T00:00:00.000Z",
              },
              { id: 8, title: "Sales", absolute_url: "https://boards.example/jobs/8" },
            ],
          }),
        };
      },
    });
    expect(greenhouse).toHaveLength(1);
    expect(greenhouse[0]).toMatchObject({
      externalId: "7",
      title: "Platform Engineer",
      url: "https://boards.example/jobs/7",
      description: "Build reliable systems.",
      provider: "publicboards",
    });

    const lever = await fetchPublicBoard({
      board: "lever",
      token: "example",
      resolve: publicResolve,
      transport: async () => ({
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify([
          {
            id: "l1",
            text: "Data Engineer",
            hostedUrl: "https://jobs.example/l1",
            categories: { location: "London" },
            descriptionPlain: "Build a data platform.",
            createdAt: 1700000000000,
          },
        ]),
      }),
    });
    expect(lever[0]).toMatchObject({
      externalId: "l1",
      organization: "example",
      location: "London",
    });
  });

  it("rejects unsafe board identifiers without making a request", async () => {
    const transport = vi.fn();
    await expect(
      fetchPublicBoard({ board: "greenhouse", token: "../../private", transport }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    expect(transport).not.toHaveBeenCalled();
  });

  it("maps unauthorized and rate-limited gateway responses to provider errors", async () => {
    const unauthorized = createGatewaySend(connector("exa", ["search"]), async () => new Response("{}", { status: 401 }));
    await expect(
      unauthorized({ operation: "search", method: "POST", path: "search", body: {} }),
    ).rejects.toMatchObject({ code: "AUTHENTICATION_FAILED" });
    const limited = createGatewaySend(connector("exa", ["search"]), async () => new Response("{}", { status: 429 }));
    await expect(
      limited({ operation: "search", method: "POST", path: "search", body: {} }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("returns an honest empty result set", async () => {
    const adapter = exaAdapterFactory({
      available: true,
      send: async () => ({ results: [] }),
      budget: budget(),
    })!;
    await expect(adapter.search("platform engineer")).resolves.toEqual([]);
  });

  it("does not send when the reservation is exhausted", async () => {
    const reserve = vi.fn(async () => {
      throw new ProviderError("BUDGET_EXHAUSTED", "The request budget is exhausted.");
    });
    const send = vi.fn(async () => ({ results: [] }));
    const adapter = exaAdapterFactory({
      available: true,
      send,
      budget: { reserve, reconcile: vi.fn(async () => undefined) },
    })!;
    await expect(adapter.search("platform engineer")).rejects.toMatchObject({ code: "BUDGET_EXHAUSTED" });
    expect(send).not.toHaveBeenCalled();
  });

  it("paginates SerpApi results and removes duplicate application links", async () => {
    const guard = budget();
    const pageOne = Array.from({ length: 10 }, (_, index) => ({
      job_id: `j${index}`,
      title: `Engineer ${index}`,
      link: `https://jobs.example/${index}`,
      apply_options: [{ link: `https://apply.example/${index}` }],
    }));
    const send: GatewaySend = vi.fn(async (request) => ({
      jobs_results:
        request.query?.page === "1"
          ? pageOne
          : [...pageOne.slice(0, 9), { job_id: "j10", title: "Engineer 10", link: "https://jobs.example/10" }],
    }));
    const adapter = serpApiAdapterFactory({ available: true, send, budget: guard })!;
    const jobs = await adapter.search("engineer", { pages: 2 });
    expect(jobs).toHaveLength(11);
    expect(send).toHaveBeenCalledTimes(2);
    expect(guard.reserve).toHaveBeenCalledTimes(2);
    expect(new Set(jobs.map((job) => job.link)).size).toBe(11);
  });
});
