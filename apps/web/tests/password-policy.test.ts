import { describe, expect, it } from "vitest";
import {
  PASSWORD_DENYLIST,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validatePassword,
} from "../src/modules/identity/password-policy";

const WEAK = [
  "1234567890",
  "qwertyuiop",
  "aaaaaaaaaa",
  "password123",
  "arsenal2026",
  "iloveyou123",
  "0987654321",
  "ababababab",
  "1234567890123456",
];

describe("NIST SP 800-63B-4 / ASVS V6 password policy", () => {
  it("ships a curated blocklist of at least 200 common/breached passwords", () => {
    expect(PASSWORD_DENYLIST.length).toBeGreaterThanOrEqual(200);
    const required = [
      "password", "12345678", "123456789", "1234567890", "qwertyuiop", "qwerty123",
      "letmein", "football", "arsenal", "chelsea", "liverpool", "manchester",
      "welcome123", "iloveyou", "admin1234", "passw0rd",
    ];
    for (const term of required) {
      expect(PASSWORD_DENYLIST.map((entry) => entry.toLowerCase())).toContain(term);
    }
  });

  it("rejects weak, sequential, repeated and contextual passwords without mutating input", () => {
    for (const candidate of WEAK) {
      const frozen = candidate.slice();
      const verdict = validatePassword(candidate, { email: "writer@example.test" });
      expect(verdict.ok, `expected rejection: ${candidate}`).toBe(false);
      expect(verdict.reason).toBeTruthy();
      expect(candidate).toBe(frozen);
    }
    expect(
      validatePassword("writer-secret-2026", { email: "writer@example.test" }).ok,
    ).toBe(false);
    expect(validatePassword("my-inkwellio-story-2026").ok).toBe(false);
  });

  it("accepts ordinary passphrases and refuses length bounds", () => {
    expect(validatePassword("bright green matchday notebook").ok).toBe(true);
    expect(validatePassword("Tactical notes from the away end 2026").ok).toBe(true);
    expect(validatePassword("short".padEnd(PASSWORD_MIN_LENGTH - 1, "x")).ok).toBe(false);
    expect(validatePassword("a".repeat(PASSWORD_MAX_LENGTH + 1)).ok).toBe(false);
  });

  it("mutation proof: a length-only validator would accept every weak password the policy rejects", () => {
    // Simulates removing the blocklist/sequence/repetition/context checks.
    const mutated = (candidate: string) => ({
      ok: candidate.length >= PASSWORD_MIN_LENGTH && candidate.length <= PASSWORD_MAX_LENGTH,
    });
    for (const candidate of WEAK) {
      expect(mutated(candidate).ok).toBe(true);
      expect(validatePassword(candidate).ok).toBe(false);
    }
  });
});
