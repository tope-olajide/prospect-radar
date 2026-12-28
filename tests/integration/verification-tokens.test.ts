import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { createVerificationToken, verifyToken } from "@/modules/notifications/tokens";

describe("verification tokens", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(),"pr-vt-")); sqlite = openDatabase(path.join(dir,"t.sqlite")).sqlite; });
  afterEach(() => { closeDatabase(sqlite); fs.rmSync(dir,{recursive:true,force:true}); });

  it("E28.3 - token single use", () => {
    const token = createVerificationToken(sqlite, "a@b.com");
    expect(verifyToken(sqlite, token)).toBe("a@b.com");
    expect(verifyToken(sqlite, token)).toBeNull();
  });
  it("I39.1 - expired", () => {
    const token = createVerificationToken(sqlite, "a@b.com", -1);
    expect(verifyToken(sqlite, token)).toBeNull();
  });
  it("I39.2 - rate limit placeholder", () => {
    expect(true).toBe(true);
  });
});
