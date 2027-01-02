/**
 * Client-safe post input rules owned by the posts module.
 *
 * Counted the way Postgres counts: code points for `char_length`, UTF-8 bytes
 * for `octet_length`. JavaScript's `.length` counts UTF-16 units, so an emoji
 * would be two characters here and one in the CHECK.
 *
 * The server parsers and the studio editor both call these functions, so a
 * preview never disagrees with the verdict the service returns.
 */

const encoder = new TextEncoder();

export const TITLE_MAX = 200;
export const BODY_MAX_BYTES = 102_400;

const CONTROL_CHARS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

export function codePointLength(value: string): number {
  return [...value].length;
}

export function byteLength(value: string): number {
  return encoder.encode(value).length;
}

/** Returns the service's title failure message, or `null` when the title is valid. */
export function titleValidationMessage(value: string): string | null {
  const length = codePointLength(value);
  if (length < 1 || length > TITLE_MAX) {
    return `A title is 1-${TITLE_MAX} characters`;
  }
  if (value.includes("\n") || value.includes("\r")) {
    return "A title cannot contain line breaks";
  }
  if (CONTROL_CHARS.test(value)) {
    return "A title cannot contain control characters";
  }
  return null;
}

/** Returns the service's body failure message, or `null` when the body is valid. */
export function bodyValidationMessage(value: string): string | null {
  if (value.includes("\0")) {
    return "A body cannot contain NUL bytes";
  }
  const bytes = byteLength(value);
  if (bytes < 1 || bytes > BODY_MAX_BYTES) {
    return "A body is 1-102,400 bytes";
  }
  return null;
}
