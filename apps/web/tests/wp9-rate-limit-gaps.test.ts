import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "../src/app/api/auth/[...all]/route";

/**
 * WP9 rate-limit gap: GET /api/auth/verify-email.
 *
 * The verification link is a signed JWT whose payload names the account. The
 * limiter is therefore two-dimensional: the trusted client IP, and the account
 * email inside the token. These tests pin both dimensions without a database,
 * so the counter store falls back to the in-memory implementation.
 */

const savedDatabaseUrl = process.env.DATABASE_URL;

function verificationToken(email: string): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
    "utf8",
  ).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ email }), "utf8").toString("base64url");
  // Structurally valid JWT, deliberately unsigned: the limiter only reads the
  // email claim as a bucket key, and Better Auth rejects the signature later.
  return `${header}.${payload}.not-a-valid-signature`;
}

function verifyRequest(ip: string, email: string): NextRequest {
  return new NextRequest(
    `http://localhost:3000/api/auth/verify-email?token=${encodeURIComponent(verificationToken(email))}`,
    {
      method: "GET",
      headers: { "x-vercel-forwarded-for": ip },
    },
  );
}

describe("verify-email rate limiting", () => {
  beforeAll(() => {
    delete process.env.DATABASE_URL;
  });

  afterAll(() => {
    if (savedDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = savedDatabaseUrl;
    }
  });

  it("stops a per-IP burst even when every attempt names a different account", async () => {
    const ip = "203.0.113.210";
    let last: Response | undefined;

    for (let i = 0; i < 6; i += 1) {
      last = await GET(verifyRequest(ip, `verify-ip-burst-${i}@example.com`));
      if (i < 5) expect(last.status).not.toBe(429);
    }

    expect(last!.status).toBe(429);
    expect(last!.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(await last!.json()).toMatchObject({ code: "RATE_LIMITED", status: 429 });
  });

  it("stops a per-account burst that rotates the trusted IP header", async () => {
    const email = "verify-account-burst@example.com";
    let last: Response | undefined;

    for (let i = 0; i < 6; i += 1) {
      last = await GET(verifyRequest(`203.0.113.${220 + i}`, email));
      if (i < 5) expect(last.status).not.toBe(429);
    }

    expect(last!.status).toBe(429);
    expect(last!.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(await last!.json()).toMatchObject({ code: "RATE_LIMITED", status: 429 });
  });
});
