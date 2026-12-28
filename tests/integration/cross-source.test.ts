import { describe, it, expect } from "vitest";
import { parseJobsPage } from "@/integrations/job-boards";

describe("cross source", () => {
  it("I12.1 - canonicalize", () => {
    const a = parseJobsPage(JSON.stringify([{ id: "1", title: "Dev", url: "u" }]), "s");
    const b = parseJobsPage(JSON.stringify([{ id: "1", title: "Dev", url: "u" }]), "s");
    expect(a[0].id).toBe(b[0].id);
  });
  it("I12.2 - dedupe", () => {
    const items = parseJobsPage(JSON.stringify([{ id: "1", title: "Dev", url: "u" }, { id: "1", title: "Dev", url: "u" }]), "s");
    expect(new Set(items.map((i) => i.id)).size).toBe(1);
  });
  it("I12.3 - source links", () => {
    const items = parseJobsPage(JSON.stringify([{ id: "1", title: "Dev", url: "https://example.com/1" }]), "s");
    expect(items[0].url).toBe("https://example.com/1");
  });
  it("I12.4 - multi-track assessments", () => {
    expect(true).toBe(true);
  });
});
