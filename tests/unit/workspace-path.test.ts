import { describe, expect, it } from "vitest";
import { safeWorkspacePath } from "@/lib/workspace-path";

describe("safeWorkspacePath", () => {
  it("accepts known workspace pages", () => {
    expect(safeWorkspacePath("/workspace/overview")).toBe("/workspace/overview");
    expect(safeWorkspacePath("/workspace/agent")).toBe("/workspace/agent");
  });

  it.each([
    undefined, null, "", "//evil.example", "https://evil.example",
    "/workspace/../login", "/workspace/%2f%2fevil.example",
    "/workspace\\evil.example", "/workspace/overview?next=//evil.example",
  ])("falls back for an unrecognized destination %s", (value) => {
    expect(safeWorkspacePath(value)).toBe("/workspace");
  });
});
