import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
export const DEFAULT_RECOVERY_CODE_COUNT = 10;

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=-]/g, "");
  if (!cleaned) throw new Error("Empty base32 value");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const character of cleaned) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index === -1) throw new Error("Invalid base32 character");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(bytes = 20): string {
  if (!Number.isInteger(bytes) || bytes < 16 || bytes > 64) {
    throw new Error("TOTP secret length must be between 16 and 64 bytes");
  }
  return base32Encode(crypto.randomBytes(bytes));
}

function hotp(key: Buffer, counter: number, digits: number): string {
  const buffer = Buffer.alloc(8);
  const high = Math.floor(counter / 0x1_0000_0000);
  const low = counter >>> 0;
  buffer.writeUInt32BE(high >>> 0, 0);
  buffer.writeUInt32BE(low >>> 0, 4);
  const digest = crypto.createHmac("sha1", key).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function generateTotp(
  secret: string,
  options: { step?: number; now?: Date | number; digits?: number; period?: number } = {},
): string {
  const period = options.period ?? TOTP_PERIOD_SECONDS;
  const digits = options.digits ?? TOTP_DIGITS;
  const milliseconds =
    options.now instanceof Date ? options.now.getTime() : (options.now ?? Date.now());
  const step = options.step ?? Math.floor(milliseconds / 1000 / period);
  return hotp(base32Decode(secret), Math.max(0, step), digits);
}

export function verifyTotp(
  secret: string,
  code: string,
  options: { now?: Date | number; digits?: number; period?: number; window?: number } = {},
): { matchedStep: number } | null {
  const digits = options.digits ?? TOTP_DIGITS;
  const period = options.period ?? TOTP_PERIOD_SECONDS;
  const window = options.window ?? 1;
  const submitted = code.trim();
  if (!new RegExp(`^\\d{${digits}}$`).test(submitted)) return null;
  let key: Buffer;
  try {
    key = base32Decode(secret);
  } catch {
    return null;
  }
  const milliseconds =
    options.now instanceof Date ? options.now.getTime() : (options.now ?? Date.now());
  const currentStep = Math.floor(milliseconds / 1000 / period);
  const provided = Buffer.from(submitted, "utf8");
  for (let delta = -window; delta <= window; delta++) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = Buffer.from(hotp(key, step, digits), "utf8");
    if (
      expected.length === provided.length &&
      crypto.timingSafeEqual(expected, provided)
    ) {
      return { matchedStep: step };
    }
  }
  return null;
}

export function generateRecoveryCodes(count = DEFAULT_RECOVERY_CODE_COUNT): string[] {
  const bounded = Math.max(4, Math.min(20, Math.trunc(count)));
  const codes = new Set<string>();
  while (codes.size < bounded) {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
    codes.add(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return [...codes];
}

export function normalizeRecoveryCode(input: string): string | null {
  const cleaned = input.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!/^[A-F0-9]{10}$/.test(cleaned)) return null;
  return `${cleaned.slice(0, 5)}-${cleaned.slice(5)}`;
}

export function hashRecoveryCode(normalizedCode: string): string {
  return crypto.createHash("sha256").update(normalizedCode, "utf8").digest("hex");
}

export function otpauthUri(
  secret: string,
  email: string,
  issuer = "Prospect Radar",
): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
