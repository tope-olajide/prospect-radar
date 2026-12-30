import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { runtimeConfig } from "@/lib/config";

const KEY_FILE = ".notification-key";
const CIPHER_VERSION = "v1";
const AAD = Buffer.from("prospect-radar.notification.v1");

let cachedKey: Buffer | null = null;

function keyFromSecret(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export function getNotificationKey(): Buffer {
  if (cachedKey) return cachedKey;
  const configured = process.env.NOTIFICATION_ENCRYPTION_KEY?.trim();
  if (configured) {
    cachedKey = keyFromSecret(configured);
    return cachedKey;
  }
  const filePath = path.join(runtimeConfig.PROSPECT_RADAR_DATA_DIR, KEY_FILE);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    const existing = fs.readFileSync(filePath);
    if (existing.length === 32) {
      cachedKey = Buffer.from(existing);
      return cachedKey;
    }
  } catch {
    // A missing local key is normal on first run. Create a server-only key below.
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(filePath, generated, { mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Some filesystems do not support POSIX modes. The file remains outside the public tree.
  }
  cachedKey = generated;
  return cachedKey;
}

export function resetNotificationKeyCacheForTests(): void {
  cachedKey = null;
}

export function normalizeEmailAddress(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const address = value.trim().toLowerCase();
  if (!address || address.length > 254) return null;
  if (/[\u0000-\u0020\u007f]/.test(address)) return null;
  if (address.split("@").length !== 2) return null;
  if (!/^[^@]+@[^@]+\.[^@]+$/.test(address)) return null;
  return address;
}

export function encryptSensitive(value: string, key: Buffer = getNotificationKey()): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [CIPHER_VERSION, iv.toString("base64"), tag.toString("base64"), ciphertext.toString("base64")].join(".");
}

export function decryptSensitive(value: string, key: Buffer = getNotificationKey()): string {
  const [version, iv, tag, ciphertext] = value.split(".");
  if (version !== CIPHER_VERSION || !iv || !tag || !ciphertext) {
    throw new Error("Unsupported notification payload format.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAAD(AAD);
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64")), decipher.final()]).toString("utf8");
}

export function addressLookupHash(address: string, key: Buffer = getNotificationKey()): string {
  return crypto.createHmac("sha256", key).update(address, "utf8").digest("hex");
}
