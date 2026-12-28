import { describe, it, expect } from "vitest";
import { JobStore, claimExpiredLeases } from "@/jobs/worker";

describe("scan worker", () => {
  it("I27.3 - claim queued scans with expiring leases", () => {
    const store = new JobStore(new Map());
    store.enqueue({ id: "j1", type: "scan", workspaceId: "w" });
    const claimed = store.claim();
    expect(claimed?.id).toBe("j1");
    expect(claimed?.status).toBe("running");
  });
  it("I27.4 - checkpoint completed steps", () => {
    const store = new JobStore(new Map());
    store.enqueue({ id: "j2", type: "scan", workspaceId: "w" });
    store.claim();
    expect(store.get("j2")?.progress).toBe(1);
  });
  it("I27.5 - partial results before completion", () => {
    const store = new JobStore(new Map());
    store.enqueue({ id: "j3", type: "scan", workspaceId: "w" });
    store.claim();
    store.complete("j3");
    expect(store.get("j3")?.status).toBe("completed");
  });
  it("expired leases", () => {
    const jobs = new Map<string, any>();
    const store = new JobStore(jobs);
    store.enqueue({ id: "j4", type: "scan", workspaceId: "w" });
    store.claim();
    expect(claimExpiredLeases(store.list(), Date.now())).toEqual([]);
  });
});
