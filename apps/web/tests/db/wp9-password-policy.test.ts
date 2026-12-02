import { describe, expect, it } from "vitest";
import { handleAuthPost } from "../../src/modules/identity";
import { DATABASE_URL } from "./wp3a/harness";

function signUpRequest(email: string, password: string): Request {
  return new Request("http://localhost:3000/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Weak Password Writer", email, password }),
  });
}

describe.skipIf(!DATABASE_URL)("password policy on sign-up and reset HTTP boundary", () => {
  for (const weak of ["1234567890", "qwertyuiop", "password123", "aaaaaaaaaa"]) {
    it(`rejects ${weak} with a 400 validation response`, async () => {
      const response = await handleAuthPost(signUpRequest(`weak-${weak}@example.test`, weak));
      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe("VALIDATION_ERROR");
      expect(body.message).toMatch(/common|keyboard|repeated|at least/i);
    });
  }

  it("rejects an email-derived password with a clear reason", async () => {
    const email = "goalkeeper@example.test";
    const response = await handleAuthPost(signUpRequest(email, "goalkeeper-2026"));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { message: string };
    expect(body.message).toMatch(/email name/i);
  });
});
