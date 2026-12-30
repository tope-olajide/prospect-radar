import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { createPacket } from "@/modules/preparation";
import { createManualDraft } from "@/modules/preparation/generate";
import { createBusinessSignal } from "@/modules/signals";
import { seedBaseline } from "./preparation-fixtures";

describe("client preparation drafts", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-client-prep-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("creates an editable company brief from confirmed claims and gaps, without inventing rates", () => {
    const seed = seedBaseline(sqlite, {
      workspaceId: "w1",
      type: "client",
      requirements: ["React", "Kubernetes"],
      title: "Design partner engagement",
    });
    const packet = createPacket(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
    });
    const draft = createManualDraft(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      packetId: packet.id,
      documentType: "company_brief",
    });
    expect(draft.content).toContain("# Company brief");
    expect(draft.content).toContain("Confirmed source material");
    expect(draft.content).toContain("Kubernetes");
    expect(draft.content).toMatch(/Gaps to confirm/);
    expect(draft.content).not.toMatch(/\$\d|per hour|retainer/i);
    expect(draft.currentRevision.evidenceRefs[0].factId).toBe(seed.factId);

    const signal = createBusinessSignal(sqlite, seed.workspaceId, {
      opportunityId: seed.opportunityId,
      kind: "inferred_need",
      title: "A new accessibility programme",
      excerpt: "The team is preparing an accessibility programme.",
      sourceUrl: "https://example.com/observations/accessibility",
    });
    const sourced = createManualDraft(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
      packetId: packet.id,
      documentType: "company_brief",
    });
    expect(sourced.content).toContain(`[signal:${signal.id}]`);
    expect(sourced.content).toContain("hypothesis; an inferred need, not a confirmed request");
    expect(sourced.content).toContain(signal.sourceUrl);
    expect(sourced.content).toContain("Opportunity context");
    expect(sourced.content).not.toMatch(/the business requested work/i);
  });

  it("refuses document types that do not belong to the client track", () => {
    const seed = seedBaseline(sqlite, { workspaceId: "w1", type: "client" });
    const packet = createPacket(sqlite, {
      workspaceId: seed.workspaceId,
      opportunityId: seed.opportunityId,
    });
    expect(() =>
      createManualDraft(sqlite, {
        workspaceId: seed.workspaceId,
        opportunityId: seed.opportunityId,
        packetId: packet.id,
        documentType: "resume",
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_DOCUMENT_TYPE" }));
  });
});
