import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-auth-"));
process.env.PROSPECT_RADAR_DATA_DIR = tmpDir;
process.env.PROSPECT_RADAR_SEED_USERNAME = "owner";
process.env.PROSPECT_RADAR_SEED_PASSWORD = "secret";

export { tmpDir };
