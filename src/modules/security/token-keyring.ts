import crypto from "node:crypto";

export class TokenKeyringConfigurationError extends Error {
  constructor(message = "Integration token encryption is not configured.") {
    super(message);
    this.name = "TokenKeyringConfigurationError";
  }
}

export interface EncryptedSecret {
  ciphertext: string;
  keyId: string;
}

type Keyring = {
  activeKeyId: string;
  keys: Map<string, Buffer>;
};

const CIPHER_VERSION = "v1";

function decodeKey(keyId: string, value: unknown): Buffer {
  if (typeof value !== "string") {
    throw new TokenKeyringConfigurationError(`Encryption key "${keyId}" is invalid.`);
  }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) {
    throw new TokenKeyringConfigurationError(
      `Encryption key "${keyId}" must decode to exactly 32 bytes.`,
    );
  }
  return key;
}

/**
 * Read a versioned server-only keyring from the environment. The current key
 * encrypts new values; older keys remain readable until rotation completes.
 */
export function getBoxTokenKeyring(): Keyring {
  const raw = process.env.BOX_TOKEN_ENCRYPTION_KEYS?.trim();
  const activeKeyId = process.env.BOX_TOKEN_ENCRYPTION_ACTIVE_KEY_ID?.trim();
  if (!raw || !activeKeyId) throw new TokenKeyringConfigurationError();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TokenKeyringConfigurationError("The Box encryption keyring is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TokenKeyringConfigurationError("The Box encryption keyring must be an object.");
  }
  const keys = new Map<string, Buffer>();
  for (const [keyId, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!keyId || keyId.length > 64) {
      throw new TokenKeyringConfigurationError("A Box encryption key id is invalid.");
    }
    keys.set(keyId, decodeKey(keyId, value));
  }
  if (!keys.has(activeKeyId)) {
    throw new TokenKeyringConfigurationError(
      "The active Box encryption key is not present in the keyring.",
    );
  }
  return { activeKeyId, keys };
}

export function isBoxTokenEncryptionConfigured(): boolean {
  try {
    getBoxTokenKeyring();
    return true;
  } catch {
    return false;
  }
}

function contextBuffer(context: string): Buffer {
  if (!context.trim()) throw new Error("Encryption context is required.");
  return Buffer.from(`prospect-radar.integration.v1|${context}`);
}

export function encryptIntegrationSecret(
  value: string,
  context: string,
  keyring: Keyring = getBoxTokenKeyring(),
): EncryptedSecret {
  const key = keyring.keys.get(keyring.activeKeyId);
  if (!key) throw new TokenKeyringConfigurationError();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(contextBuffer(context));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    keyId: keyring.activeKeyId,
    ciphertext: [
      CIPHER_VERSION,
      iv.toString("base64url"),
      tag.toString("base64url"),
      ciphertext.toString("base64url"),
    ].join("."),
  };
}

export function decryptIntegrationSecret(
  encrypted: EncryptedSecret,
  context: string,
  keyring: Keyring = getBoxTokenKeyring(),
): string {
  const key = keyring.keys.get(encrypted.keyId);
  if (!key) {
    throw new TokenKeyringConfigurationError(
      "The encryption key needed for this Box connection is unavailable.",
    );
  }
  const [version, iv, tag, ciphertext] = encrypted.ciphertext.split(".");
  if (version !== CIPHER_VERSION || !iv || !tag || !ciphertext) {
    throw new Error("Unsupported encrypted secret format.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(contextBuffer(context));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/** Re-encrypt with the current key without ever returning plaintext to callers. */
export function rotateIntegrationSecret(
  encrypted: EncryptedSecret,
  context: string,
): EncryptedSecret {
  const keyring = getBoxTokenKeyring();
  return encryptIntegrationSecret(
    decryptIntegrationSecret(encrypted, context, keyring),
    context,
    keyring,
  );
}

export function generatePkceVerifier(): string {
  return crypto.randomBytes(48).toString("base64url");
}

export function pkceChallenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function hashOAuthState(state: string): string {
  return crypto.createHash("sha256").update(state, "utf8").digest("hex");
}
