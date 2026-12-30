import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { createPacket } from "@/modules/preparation";
import { generateDocument } from "@/modules/preparation/generate";
import { listDocuments } from "@/modules/documents";
import { groundedConnector, modelJson } from "./model-fixtures";
import { seedBaseline } from "./preparation-fixtures";

describe("career preparation with a grounded model", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-career-prep-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function setup() {
    const baseline = seedBaseline(sqlite, { workspaceId: "w1" });
    const packet = createPacket(sqlite, {
      workspaceId: baseline.workspaceId,
      opportunityId: baseline.opportunityId,
    });
    return { ...baseline, packet };
  }

  it("saves a resume only when every model citation is in the packet", async () => {
    const setupData = setup();
    const document = await generateDocument(sqlite, {
      workspaceId: setupData.workspaceId,
      opportunityId: setupData.opportunityId,
      packetId: setupData.packet.id,
      documentType: "resume",
      consent: true,
      model: "test-model",
      discover: async () => groundedConnector(),
      transport: {
        async generate() {
          return modelJson({
            title: "Platform engineer resume",
            sections: [
              {
                heading: "Relevant experience",
                text: "Built production React and TypeScript applications.",
                evidenceRefs: [setupData.factId],
              },
            ],
            missingInformation: [],
          });
        },
      },
    });
    expect(document.type).toBe("resume");
    expect(document.currentRevision.content).toContain("Relevant experience");
    expect(document.currentRevision.evidenceRefs[0].factId).toBe(setupData.factId);
    expect(document.currentRevision.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(listDocuments(sqlite, setupData.workspaceId, setupData.opportunityId)).toHaveLength(1);
  });

  it("rejects an unsupported model claim without saving a document", async () => {
    const setupData = setup();
    await expect(
      generateDocument(sqlite, {
        workspaceId: setupData.workspaceId,
        opportunityId: setupData.opportunityId,
        packetId: setupData.packet.id,
        documentType: "cover_letter",
        consent: true,
        model: "test-model",
        discover: async () => groundedConnector(),
        transport: {
          async generate() {
            return modelJson({
              title: "Cover letter",
              sections: [
                { heading: "Claim", text: "Invented experience.", evidenceRefs: ["made-up-fact"] },
              ],
              missingInformation: [],
            });
          },
        },
      }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_CLAIMS" });
    expect(listDocuments(sqlite, setupData.workspaceId, setupData.opportunityId)).toHaveLength(0);
  });

  it("keeps the packet and allows manual editing when the model fails", async () => {
    const setupData = setup();
    await expect(
      generateDocument(sqlite, {
        workspaceId: setupData.workspaceId,
        opportunityId: setupData.opportunityId,
        packetId: setupData.packet.id,
        documentType: "cover_letter",
        consent: true,
        model: "test-model",
        discover: async () => groundedConnector(),
        transport: {
          async generate() {
            throw new Error("provider unavailable");
          },
        },
      }),
    ).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE" });
    expect(createPacket(sqlite, {
      workspaceId: setupData.workspaceId,
      opportunityId: setupData.opportunityId,
    }).id).toBeTruthy();
    expect(listDocuments(sqlite, setupData.workspaceId, setupData.opportunityId)).toHaveLength(0);
  });

  it("does not call the model without processing consent", async () => {
    const setupData = setup();
    let called = false;
    await expect(
      generateDocument(sqlite, {
        workspaceId: setupData.workspaceId,
        opportunityId: setupData.opportunityId,
        packetId: setupData.packet.id,
        documentType: "application_answers",
        consent: false,
        model: "test-model",
        discover: async () => groundedConnector(),
        transport: {
          async generate() {
            called = true;
            return modelJson({ title: "x", sections: [], missingInformation: [] });
          },
        },
      }),
    ).rejects.toMatchObject({ code: "MODEL_CONSENT_REQUIRED" });
    expect(called).toBe(false);
  });
});
