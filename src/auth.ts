const encoder = new TextEncoder();
// The highest PBKDF2 iteration count the Workers runtime accepts.
const ITERATIONS = 100_000;

const toHex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
const randomHex = (length: number) => toHex(crypto.getRandomValues(new Uint8Array(length)));

/** Fast hash, only for high-entropy secrets: API keys and session tokens. */
export async function sha256(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

async function derive(password: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return toHex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${toHex(salt)}:${await derive(password, salt)}`;
}

/** Without a stored hash it still does the work, so response time does not reveal whether a user exists. */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [salt, hash] = (stored ?? `${"0".repeat(32)}:${"0".repeat(64)}`).split(":");
  const actual = await derive(password, fromHex(salt));
  return crypto.subtle.timingSafeEqual(encoder.encode(actual), encoder.encode(hash)) && !!stored;
}

export function bearer(header: string | undefined): string | null {
  return header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? null;
}

export const generateKey = () => "cag_" + randomHex(24);
export const generateSession = () => "cas_" + randomHex(32);
