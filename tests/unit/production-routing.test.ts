import { describe, expect, it } from "vitest";
import { decidePostgresProductionRoute } from "@/lib/production-routing";

describe("PostgreSQL production route gate", () => {
  it("rewrites the main URL and /login onto the PostgreSQL login", () => {
    expect(decidePostgresProductionRoute("/")).toEqual({
      type: "rewrite",
      destination: "/stage/login",
    });
    expect(decidePostgresProductionRoute("/login", "?next=%2Fstage%2Fworkspace")).toEqual({
      type: "rewrite",
      destination: "/stage/login?next=%2Fstage%2Fworkspace",
    });
  });

  it("redirects legacy workspace paths into the PostgreSQL workspace", () => {
    for (const path of ["/workspace", "/workspace/overview", "/workspace/settings"]) {
      expect(decidePostgresProductionRoute(path)).toEqual({
        type: "redirect",
        destination: "/stage/workspace",
      });
    }
  });

  it("allows the PostgreSQL customer, admin and health routes", () => {
    for (const path of [
      "/stage",
      "/stage/login",
      "/stage/workspace",
      "/stage/profile",
      "/admin",
      "/admin/login",
      "/api/stage/auth/login",
      "/api/stage/workspace",
      "/api/admin/overview",
      "/api/health",
    ]) {
      expect(decidePostgresProductionRoute(path)).toEqual({ type: "next" });
    }
  });

  it("returns 404 for legacy SQLite pages and APIs", () => {
    for (const path of [
      "/agent",
      "/overview",
      "/api/auth/login",
      "/api/profile",
      "/api/runs",
      "/api/notifications",
      "/api/integrations",
    ]) {
      expect(decidePostgresProductionRoute(path)).toEqual({
        type: "not_found",
        api: path.startsWith("/api/"),
      });
    }
  });

  it("does not treat similar prefixes as allowed routes", () => {
    expect(decidePostgresProductionRoute("/stagecoach")).toEqual({
      type: "not_found",
      api: false,
    });
    expect(decidePostgresProductionRoute("/administrator")).toEqual({
      type: "not_found",
      api: false,
    });
    expect(decidePostgresProductionRoute("/api/healthz")).toEqual({
      type: "not_found",
      api: true,
    });
  });
});
