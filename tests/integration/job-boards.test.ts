import { describe, it, expect } from "vitest";
import { parseJobsPage } from "@/integrations/job-boards";

const valid = JSON.stringify([
  { id: "1", title: "Dev", url: "https://jobs.example/1", source: "board" },
]);

describe("job-boards", () => {
  it("parses source-backed job results", () => {
    const results = parseJobsPage(valid, "board");
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe("Dev");
    expect(results[0].url).toBe("https://jobs.example/1");
  });

  it("preserves the external id and source", () => {
    const result = parseJobsPage(valid, "s")[0];
    expect(result.id).toBe("s:1");
    expect(result.source).toBe("s");
  });

  it("returns no results for empty or malformed pages", () => {
    expect(parseJobsPage("[]", "s")).toHaveLength(0);
    expect(parseJobsPage("not json", "s")).toHaveLength(0);
  });

  it("drops records without a real job URL", () => {
    expect(parseJobsPage(JSON.stringify([{ id: "a", title: "Dev", url: "not-a-url" }]), "s")).toHaveLength(0);
  });
});
