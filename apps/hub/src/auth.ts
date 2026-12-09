/**
 * Authentication for the hub.
 *
 * - Humans log in with a password and receive a signed, expiring session token
 *   stored in an httpOnly cookie. The same cookie authenticates the WebSocket.
 * - Agents authenticate with a bearer token issued at registration time; only
 *   its SHA-256 hash is stored.
 */

import {
  createHmac,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { FastifyRequest } from "fastify";

const COOKIE_NAME = "deskpulse_session";

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    // Still run a comparison to keep timing roughly constant.
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export class AuthService {
  constructor(
    private readonly secret: string,
    private readonly password: string,
    private readonly ttlMs: number,
  ) {}

  /** Create a signed session token. */
  createToken(): string {
    const payload = {
      exp: Date.now() + this.ttlMs,
      nonce: randomBytes(8).toString("base64url"),
    };
    const body = b64url(JSON.stringify(payload));
    const sig = createHmac("sha256", this.secret).update(body).digest("base64url");
    return `${body}.${sig}`;
  }

  /** Verify a session token's signature and expiry. */
  verifyToken(token: string | undefined): boolean {
    if (!token) return false;
    const parts = token.split(".");
    if (parts.length !== 2) return false;
    const [body, sig] = parts;
    const expected = createHmac("sha256", this.secret).update(body).digest("base64url");
    if (!safeEqual(sig, expected)) return false;
    try {
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
        exp?: number;
      };
      return typeof payload.exp === "number" && payload.exp > Date.now();
    } catch {
      return false;
    }
  }

  checkPassword(candidate: string): boolean {
    if (!this.password) return false;
    const a = createHash("sha256").update(candidate).digest();
    const b = createHash("sha256").update(this.password).digest();
    return timingSafeEqual(a, b);
  }

  /** Extract the session cookie from a request, if present. */
  tokenFromRequest(req: FastifyRequest): string | undefined {
    const header = req.headers.cookie;
    if (!header) return undefined;
    for (const part of header.split(";")) {
      const [name, ...rest] = part.trim().split("=");
      if (name === COOKIE_NAME) return decodeURIComponent(rest.join("="));
    }
    return undefined;
  }

  cookieHeader(token: string, maxAgeSeconds: number): string {
    return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
  }

  clearCookieHeader(): string {
    return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  }

  get cookieName(): string {
    return COOKIE_NAME;
  }
}

/** Generate a fresh agent token (returned once; only the hash is stored). */
export function newAgentToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Hash an agent token for storage/comparison. */
export function hashAgentToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}