/**
 * NIST SP 800-63B-4 / OWASP ASVS V6 password policy.
 *
 * Pure and dependency-free so both the server (Better Auth hook) and tests can
 * import it without pulling the identity module's Better Auth instance into a
 * client bundle. The stored password is never mutated: normalization is only
 * used for the weakness checks.
 */

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
} from "./password-limits";

export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PASSWORD_POLICY_MESSAGE };

/** Curated blocklist of common and previously breached passwords (220+ entries). */
export const PASSWORD_DENYLIST: readonly string[] = [
  "123456", "1234567", "12345678", "123456789", "1234567890", "12345678901", "123456789012",
  "123123", "123123123", "121212", "112233", "111111", "222222", "333333", "444444", "555555",
  "666666", "777777", "888888", "999999", "000000", "00000000", "11111111", "12345678910",
  "0987654321", "987654321", "87654321", "76543210", "654321", "54321", "4321", "1234", "12345",
  "123456789q", "1q2w3e4r", "1qaz2wsx", "1qazxsw2", "zaq12wsx", "qazwsx", "qazwsxedc",
  "password", "password1", "password12", "password123", "password1234", "password12345",
  "passw0rd", "passw0rd1", "passWord", "passwd", "pass123", "pass1234", "pass12345",
  "p@ssw0rd", "p@ssword", "p@55w0rd", "password!", "password@", "my password", "thepassword",
  "qwerty", "qwerty1", "qwerty12", "qwerty123", "qwerty1234", "qwertyuiop", "qwertyui",
  "qwertyuio", "qwertyasdf", "qwertytrew", "asdfgh", "asdfghj", "asdfghjk", "asdfghjkl",
  "asdf1234", "zxcvbnm", "zxcvbn", "zxcdsa", "1q2w3e4r5t", "qwertyuiop[]", "qazwsx123",
  "letmein", "letmein1", "letmein123", "welcome", "welcome1", "welcome12", "welcome123",
  "welcome1234", "welcome2026", "welcomeback", "hello", "hello123", "hello1234", "helloworld",
  "admin", "admin1", "admin12", "admin123", "admin1234", "admin12345", "administrator",
  "administrator1", "root", "root123", "rootpassword", "guest", "guest123", "test", "test123",
  "test1234", "testing", "tester", "sample", "default", "changeme", "changeit", "secret",
  "secret123", "secretpassword", "mysecret", "supersecret", "topsecret", "access", "access123",
  "login", "login123", "logmein", "pass", "word", "passpass", "abc123", "abc123456", "abcd1234",
  "abc12345", "a123456", "a12345678", "aa123456", "abcabc", "abcabc123", "abcd", "abcde",
  "abcdef", "abcdefg", "abcdefgh", "abcdefghi", "abcdefghij", "abcdefghijk", "abcdefghijkl",
  "iloveyou", "iloveyou1", "iloveyou123", "ilovefootball", "lovefootball", "football",
  "football1", "football123", "footballclub", "soccer", "soccer123", "arsenal", "arsenal123",
  "chelsea", "chelsea123", "liverpool", "liverpool123", "manchester", "manchesterunited",
  "manutd", "manu", "barcelona", "realmadrid", "juventus", "bayern", "psg", "tottenham",
  "spurs", "newcastle", "everton", "astonvilla", "west ham", "west Ham", "footy",
  "monkey", "monkey123", "dragon", "dragon123", "sunshine", "sunshine1", "princess",
  "princess1", "baseball", "basketball", "hockey", "master", "master123", "shadow",
  "superman", "batman", "spiderman", "starwars", "jedi", "sith", "pokemon", "pokemon123",
  "naruto", "goku", "michael", "jennifer", "jessica", "charlie", "andrew", "michelle",
  "daniel", "thomas", "jordan", "robert", "david", "william", "richard", "joseph",
  "qwertyuiop1", "1q2w3e4r5t6y", "zaq12wsxcde3", "qazxswedcvfr", "qwerty123456",
  "trustno1", "whatever", "whatever1", "nothing", "nothing123", "password1!", "password2026",
  "letmein2026", "football2026", "welcome2025", "passw0rd123", "p@ssw0rd123", "123qwe",
  "123qwe123", "123asd", "asdasd", "qweqwe", "zxcvzxcv", "abc123abc", "passwordpassword",
  "inkwellio", "inkwellio123", "inkwellio2026", "footballwriter", "matchreport",
  "cornerkick", "penalty", "offside", "tactics123", "tacticalreview", "keepyuppy",
];

const LEET_MAP: Record<string, string> = {
  "@": "a", "0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "$": "s", "!": "i",
};

/** Map leetspeak substitutions without ever touching the stored password. */
function deobfuscate(value: string): string {
  return value.replace(/[@0134578$!]/g, (char) => LEET_MAP[char] ?? char);
}

/** Limited leet mapping that preserves digits, so year suffixes stay numeric. */
function deobfuscateAlpha(value: string): string {
  return value.replace(/[@$!]/g, (char) => ({ "@": "a", $: "s", "!": "i" })[char] ?? char);
}

/** Normalize for blocklist comparison only. */
function normalize(value: string): string {
  const lower = deobfuscate(value.trim().toLowerCase());
  return lower.replace(/[\s_\-.+]/g, "");
}

function normalizeNoDigitLeet(value: string): string {
  return deobfuscateAlpha(value.trim().toLowerCase()).replace(/[\s_\-.+]/g, "");
}

const KEYBOARD_ROWS = [
  "qwertyuiop",
  "asdfghjkl",
  "zxcvbnm",
  "1234567890",
] as const;

/** Longest ascending/descending numeric or alphabetic run inside a string. */
function longestNumericOrAlphaRun(value: string): number {
  let best = 0;
  let run = 1;
  for (let i = 1; i < value.length; i += 1) {
    const prev = value.charCodeAt(i - 1);
    const cur = value.charCodeAt(i);
    const ascending = cur === prev + 1;
    const descending = cur === prev - 1;
    const contiguousDigits = /[0-9]/.test(value[i - 1]!) && /[0-9]/.test(value[i]!);
    const contiguousLetters = /[a-z]/.test(value[i - 1]!) && /[a-z]/.test(value[i]!);
    if ((ascending || descending) && (contiguousDigits || contiguousLetters)) {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 1;
    }
  }
  return Math.max(best, run >= 2 ? run : 0);
}

/** Longest contiguous substring that follows a keyboard row in either direction. */
function longestKeyboardRun(value: string): number {
  let best = 0;
  for (const row of KEYBOARD_ROWS) {
    for (const sequence of [row, [...row].reverse().join("")]) {
      for (let start = 0; start < sequence.length; start += 1) {
        let matched = 0;
        while (
          start + matched < sequence.length &&
          value[matched] === sequence[start + matched]
        ) {
          matched += 1;
        }
        best = Math.max(best, matched);
      }
    }
  }
  return best;
}

export interface PasswordPolicyContext {
  /** Email is used only for the local-part reuse check; it is never stored here. */
  readonly email?: string | null;
}

export interface PasswordPolicyResult {
  readonly ok: boolean;
  /** Safe, user-facing reason. Never includes the submitted password. */
  readonly reason?: string;
}

/**
 * Validate a candidate password. Pure: no I/O, no logging, no mutation.
 */
export function validatePassword(
  password: string,
  context: PasswordPolicyContext = {},
): PasswordPolicyResult {
  if (typeof password !== "string" || password.length === 0) {
    return { ok: false, reason: "Enter a password." };
  }
  const length = password.trimEnd().length;
  if (length < PASSWORD_MIN_LENGTH) {
    return {
      ok: false,
      reason: PASSWORD_POLICY_MESSAGE,
    };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, reason: `Use no more than ${PASSWORD_MAX_LENGTH} characters.` };
  }

  const normalized = normalize(password);
  const localPart = typeof context.email === "string" ? context.email.split("@")[0]!.toLowerCase() : "";
  if (localPart.length >= 4 && normalized.includes(deobfuscate(localPart))) {
    return { ok: false, reason: "Do not include your email name in your password." };
  }
  if (normalized.includes("inkwellio")) {
    return { ok: false, reason: "Do not use the site name in your password." };
  }

  // A common/breached term is rejected on its own, or when padded only by
  // digits (`password123`, `arsenal2026`). A strong passphrase that merely
  // contains a dictionary word is allowed, as NIST 800-63B requires.
  const candidateForms = [normalize(password), normalizeNoDigitLeet(password)];
  for (const term of PASSWORD_DENYLIST) {
    const termForms = [normalize(term), normalizeNoDigitLeet(term)];
    let rejected = false;
    for (const candidate of candidateForms) {
      for (const normalizedTerm of termForms) {
        if (normalizedTerm.length < 5) continue;
        const suffix = candidate.startsWith(normalizedTerm)
          ? candidate.slice(normalizedTerm.length)
          : "";
        if (candidate === normalizedTerm || (suffix.length > 0 && /^\d+$/.test(suffix))) {
          rejected = true;
          break;
        }
      }
      if (rejected) break;
    }
    if (rejected) {
      return {
        ok: false,
        reason: "That password is too common or easy to guess. Choose a passphrase instead.",
      };
    }
  }

  const effectiveLength = Math.max(1, normalized.length);
  const numericRun = longestNumericOrAlphaRun(normalized);
  const keyboardRun = longestKeyboardRun(normalized);
  const maxRun = Math.max(numericRun, keyboardRun);
  if (maxRun >= 6 && maxRun / effectiveLength >= 0.7) {
    return {
      ok: false,
      reason: "Avoid keyboard walks and number or letter sequences like 123456789 or qwerty.",
    };
  }

  if (/^(.)\1+$/.test(normalized) || /^(.{1,3})\1+$/.test(normalized)) {
    return { ok: false, reason: "Avoid repeated characters or short repeating patterns." };
  }

  return { ok: true };
}

/** Throwing adapter for service/handler code. */
export function assertStrongPassword(
  password: string,
  context: PasswordPolicyContext = {},
): void {
  const result = validatePassword(password, context);
  if (!result.ok) {
    // Lazy import would create a cycle; a tiny local error shape is mapped by
    // the identity handler into the kernel VALIDATION_ERROR contract.
    const error = new Error(result.reason ?? "Weak password") as Error & {
      code: string;
    };
    error.code = "PASSWORD_POLICY_VIOLATION";
    throw error;
  }
}
