import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const CRITICAL_TABLES = [
  "workspaces",
  "profiles",
  "opportunities",
  "evidence_files",
  "generated_documents",
  "document_box_uploads",
  "jobs",
  "runs",
] as const;

export interface BackupResult {
  createdAt: string;
  bytes: number;
  checksum: string;
  integrity: "ok";
  counts: Record<string, number>;
}

export async function backupDatabase(input: {
  sourcePath: string;
  destinationPath: string;
  now?: Date;
}): Promise<BackupResult> {
  const sourcePath = path.resolve(input.sourcePath);
  const destinationPath = path.resolve(input.destinationPath);
  if (!fs.existsSync(sourcePath)) {
    throw new Error("The source database does not exist.");
  }
  if (sourcePath === destinationPath) {
    throw new Error("The backup destination must differ from the source database.");
  }
  if (fs.existsSync(destinationPath)) {
    throw new Error("The backup destination already exists.");
  }

  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  const source = new Database(sourcePath, { readonly: true });
  try {
    await source.backup(destinationPath);
  } finally {
    source.close();
  }

  const backup = new Database(destinationPath, { readonly: true });
  try {
    const integrityRows = backup.pragma("integrity_check") as Array<{ integrity_check: string }>;
    const integrity = integrityRows.map((row) => row.integrity_check).join("; ");
    if (integrity !== "ok") {
      throw new Error("The database backup failed its integrity check.");
    }

    const existing = new Set(
      (
        backup
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all() as Array<{ name: string }>
      ).map((row) => row.name),
    );
    const counts: Record<string, number> = {};
    for (const table of CRITICAL_TABLES) {
      if (!existing.has(table)) continue;
      counts[table] = (
        backup.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get() as { count: number }
      ).count;
    }

    const bytes = fs.statSync(destinationPath).size;
    const checksum = crypto
      .createHash("sha256")
      .update(fs.readFileSync(destinationPath))
      .digest("hex");

    return {
      createdAt: (input.now ?? new Date()).toISOString(),
      bytes,
      checksum,
      integrity: "ok",
      counts,
    };
  } finally {
    backup.close();
  }
}
