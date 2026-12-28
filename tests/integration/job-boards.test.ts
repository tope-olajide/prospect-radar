import { describe, it, expect } from "vitest";
import { parseJobsPage } from "@/integrations/job-boards";

describe("job-boards", () => {
  it("I08.4 - parse job results", () => {
    const results = parseJobsPage(JSON.stringify([{ id: "1", title: "Dev", url: "https://example.com/1", source: "board" }]), "board");
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe("Dev");
  });
  it("I11.1 - source link preserved", () => {
    const results = parseJobsPage(JSON.stringify([{ id: "1", title: "Dev", url: "https://example.com/1" }]), "board");
    expect(results[0].url).toBe("https://example.com/1");
  });
  it("I11.2 - id", () => {
    const r = parseJobsPage(JSON.stringify([{ id: "a", url: "u" }]), "s");
    expect(r[0].id).toBe("a");
  });
  it("I11.3", () => {
    expect(parseJobsPage("[]", "s")).toHaveLength(0);
  });
  it("I11.4", () => {
    expect(parseJobsPage("not json", "s")).toHaveLength(0);
  });
  it("I11.5", () => {
    const r = parseJobsPage(JSON.stringify([{ id: "1", title: "t" }]), "s");
    expect(r[0].source).toBe("s");
  });
});
