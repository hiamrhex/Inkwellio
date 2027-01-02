import { describe, expect, it } from "vitest";
import {
  BODY_MAX_BYTES,
  TITLE_MAX,
  bodyValidationMessage,
  byteLength,
  codePointLength,
  parseBodyMarkdown,
  parseTitle,
  titleValidationMessage,
} from "../src/modules/posts";
import { MAX_POST_TOPICS, toggleTopicSelection } from "../src/modules/topics";
import {
  RESERVED_SLUGS,
  slugify,
  slugifyHandlePreview,
} from "../src/modules/publications";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
  validatePassword,
} from "../src/modules/identity";

describe("client and server input rules share one owner", () => {
  it("server title parser and preview validator agree on every rule", () => {
    expect(codePointLength("😀")).toBe(1);
    expect(TITLE_MAX).toBe(200);

    const cases = [
      "",
      "A valid title",
      "a".repeat(200),
      "a".repeat(201),
      "😀".repeat(200),
      "two\nlines",
      "two\rlines",
      "bad\u0007control",
    ];
    for (const value of cases) {
      const message = titleValidationMessage(value);
      if (message === null) {
        expect(parseTitle(value)).toBe(value);
      } else {
        expect(() => parseTitle(value)).toThrow(message);
      }
    }
  });

  it("server body parser and preview validator agree on bytes and NUL", () => {
    expect(byteLength("é")).toBe(2);
    expect(BODY_MAX_BYTES).toBe(102_400);

    const atCap = "a".repeat(BODY_MAX_BYTES);
    const cases = ["", atCap, `${atCap}a`, "ok\0nope", "é".repeat(51_200), "é".repeat(51_201)];
    for (const value of cases) {
      const message = bodyValidationMessage(value);
      if (message === null) {
        expect(parseBodyMarkdown(value)).toBe(value);
      } else {
        expect(() => parseBodyMarkdown(value)).toThrow(message);
      }
    }
  });

  it("topic ceiling is owned by the topics module", () => {
    expect(MAX_POST_TOPICS).toBe(3);
    let selected: string[] = [];
    for (const slug of ["tactics", "analytics", "coaching"]) {
      selected = toggleTopicSelection(selected, slug).next;
    }
    const blocked = toggleTopicSelection(selected, "set-pieces");
    expect(blocked.atLimit).toBe(true);
    expect(blocked.next).toEqual(selected);
  });

  it("browser slug preview matches the server rule, reserved list, and transliteration", () => {
    expect(slugifyHandlePreview("Half-Space Notebook")).toBe("half-space-notebook");
    expect(slugifyHandlePreview("Straße Café")).toBe("strasse-cafe");
    expect(slugifyHandlePreview("Đorđe Þór")).toBe("dorde-thor");
    expect(slugifyHandlePreview("đ ð þ ı ħ ŋ ſ ƒ")).toBe("d-d-th-i-h-n-s-f");

    // Drift examples that motivated the shared module.
    expect(slugifyHandlePreview("feed")).toBe("feed");
    expect(slugifyHandlePreview("dashboard")).toBe("dashboard");
    expect(slugifyHandlePreview("edit")).toBe("edit-pub");
    expect(slugifyHandlePreview("_next")).toBe("next");

    for (const reserved of RESERVED_SLUGS) {
      expect(slugifyHandlePreview(reserved)).toBe(
        slugify(reserved, { fallback: "", reserved: true }),
      );
    }
  });

  it("password limits and minimum-length copy match the policy reason", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
    const tooShort = validatePassword("short");
    expect(tooShort).toEqual({ ok: false, reason: PASSWORD_POLICY_MESSAGE });
    expect(validatePassword("x".repeat(129))).toEqual({
      ok: false,
      reason: "Use no more than 128 characters.",
    });
    expect(validatePassword("correct horse battery staple")).toEqual({ ok: true });
  });
});
