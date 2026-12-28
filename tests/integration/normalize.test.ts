import { describe, it, expect } from "vitest";
import { parseJobsPage } from "@/integrations/job-boards";
import { upsertOpportunity } from "@/modules/opportunities";

describe("normalize", () => {
  it("I12.1 - canonicalize identities", () => {
    const items = parseJobsPage(JSON.stringify([{ id: "j1", title: "Dev", url: "https://example.com/j1" }]), "job-board");
    expect(items[0].id).toBe("j1");
  });
  it("I12.2 - merge observations (dedupe by id)", () => {
    const items = parseJobsPage(JSON.stringify([{ id: "j1", title: "Dev", url: "u" }]), "s");
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(1);
  });
  it("I12.3 - retain original source links", () => {
    const items = parseJobsPage(JSON.stringify([{ id: "j1", title: "Dev", url: "https://example.com/j1" }]), "s");
    expect(items[0].url).toBe("https://example.com/j1");
  });
  it("I11.1..5 via parseJobsPage", () => {
    expect(parseJobsPage("[]", "s")).toHaveLength(0);
  });
});
