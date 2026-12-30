import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { closeDatabase, openDatabase } from "@/db/client";
import { upsertOpportunity } from "@/modules/opportunities";
import { classifySignal, isDirectBusinessRequest } from "@/modules/sources";
import {
  createBusinessSignal,
  extractPublicContact,
  listSignals,
  signalKindLabel,
} from "@/modules/signals";

describe("business signals", () => {
  let sqlite: Database.Database;
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-signals-"));
    sqlite = openDatabase(path.join(dir, "test.sqlite")).sqlite;
    sqlite
      .prepare("INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)")
      .run("w1", "Workspace", new Date().toISOString());
  });

  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function opportunity() {
    return upsertOpportunity(sqlite, "w1", {
      provider: "firecrawl",
      trackType: "client",
      sourceUrl: "https://prospect.example/request",
      title: "Design partner request",
      excerpt: "The organization published a request for design partners.",
      observedAt: "2026-02-01T10:00:00.000Z",
      signalKind: "direct_request",
    }).id;
  }

  it("distinguishes a direct published request from an inferred potential fit", () => {
    expect(classifySignal("https://prospect.example/rfp", "RFP for design services")).toMatchObject({
      type: "procurement",
      inferredNeed: false,
    });
    expect(isDirectBusinessRequest("We are hiring engineers")).toBe(false);
    expect(isDirectBusinessRequest("Request for proposals: brand design services")).toBe(true);
    expect(signalKindLabel("inferred_need")).toBe("Potential fit (inferred need)");
  });

  it("stores a direct request with its supporting excerpt and service fit", () => {
    const opportunityId = opportunity();
    const signal = createBusinessSignal(sqlite, "w1", {
      opportunityId,
      kind: "direct_request",
      title: "Design partner request",
      excerpt: "Seeking a design partner for a published service launch.",
      sourceUrl: "https://prospect.example/request",
      serviceFit: ["Brand design"],
      discoveryQuestion: "What delivery constraints did the published request state?",
    });
    expect(signal.kind).toBe("direct_request");
    expect(signal.serviceFit).toEqual(["Brand design"]);
    expect(listSignals(sqlite, "w1", opportunityId)).toHaveLength(1);
  });

  it("records a hypothesis as inferred need, never confirmed buying intent", () => {
    const opportunityId = opportunity();
    const signal = createBusinessSignal(sqlite, "w1", {
      opportunityId,
      kind: "inferred_need",
      title: "Potential fit",
      excerpt: "The company is hiring a designer, which may imply a need.",
      sourceUrl: "https://prospect.example/news",
      serviceFit: ["Brand design"],
    });
    expect(signalKindLabel(signal.kind)).toMatch(/inferred need/i);
    expect(JSON.stringify(signal)).not.toMatch(/confirmed buying intent/i);
  });

  it("stores a public contact only when it is explicitly listed", () => {
    expect(extractPublicContact("Contact: Jane Doe, Procurement Lead", "https://prospect.example/rfp")).toMatchObject({
      name: "Jane Doe",
      role: "Procurement Lead",
      sourceUrl: "https://prospect.example/rfp",
    });
    expect(extractPublicContact("No named person is listed.", "https://prospect.example/rfp")).toBeNull();
    const opportunityId = opportunity();
    const signal = createBusinessSignal(sqlite, "w1", {
      opportunityId,
      kind: "direct_request",
      title: "Request",
      excerpt: "No contact is listed on this page.",
      sourceUrl: "https://prospect.example/request",
      contact: null,
    });
    expect(signal.contact).toBeNull();
  });

  it("refuses a contact without a permitted public source URL", () => {
    const opportunityId = opportunity();
    const signal = createBusinessSignal(sqlite, "w1", {
      opportunityId,
      kind: "direct_request",
      title: "Request",
      excerpt: "A named contact appears without a source.",
      sourceUrl: "https://prospect.example/request",
      contact: { name: "Jane Doe", role: "Lead", sourceUrl: "javascript:alert(1)" },
    });
    expect(signal.contact).toBeNull();
  });
});
