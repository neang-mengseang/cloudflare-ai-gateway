const encoder = new TextEncoder();

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison: hashing first gives both sides equal length. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  return crypto.subtle.timingSafeEqual(encoder.encode(x), encoder.encode(y));
}

export function bearer(header: string | undefined): string | null {
  return header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? null;
}

export function generateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return "cag_" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
