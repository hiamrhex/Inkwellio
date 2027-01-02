/**
 * Client-safe publication slug rules owned by the publications module.
 *
 * `RESERVED_SLUGS` is also the source of the database CHECK constraint, so the
 * generated slug, the explicit-slug parser, and the browser preview cannot
 * disagree about which names are reserved or how letters transliterate.
 */

export const RESERVED_SLUGS = [
  "about",
  "admin",
  "api",
  "edit",
  "health",
  "login",
  "new",
  "p",
  "privacy",
  "rss",
  "search",
  "settings",
  "sign-in",
  "sign-up",
  "sitemap",
  "terms",
  "topics",
  "_next",
] as const;

const RESERVED = new Set<string>(RESERVED_SLUGS);

export const MAX_SLUG_LENGTH = 64;
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Letters that NFKD does not decompose into an ASCII base. Order matters: they
 * are replaced before combining marks are stripped.
 */
const TRANSLITERATE: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  Æ: "ae",
  œ: "oe",
  Œ: "oe",
  ø: "o",
  Ø: "o",
  ł: "l",
  Ł: "l",
  đ: "d",
  Đ: "d",
  ð: "d",
  Ð: "d",
  þ: "th",
  Þ: "th",
  ı: "i",
  ħ: "h",
  ŋ: "n",
  ſ: "s",
  ƒ: "f",
};

function trimToLength(value: string, max: number): string {
  return value.slice(0, max).replace(/-+$/g, "");
}

/**
 * Deterministic, total: every input produces a string the database accepts.
 * `fallback` covers titles made only of symbols or emoji.
 */
export function slugify(
  input: string,
  options: { fallback?: string; reserved?: boolean } = {},
): string {
  const fallback = options.fallback ?? "post";

  let slug = input.normalize("NFKD");
  slug = slug.replace(/[^\u0000-\u007f]/g, (character) => TRANSLITERATE[character] ?? character);
  // Strip combining marks left by NFKD (é -> e + U+0301).
  slug = slug.replace(/[\u0300-\u036f]/g, "");
  slug = slug.toLowerCase();
  slug = slug.replace(/[^a-z0-9]+/g, "-");
  slug = slug.replace(/^-+|-+$/g, "");
  slug = trimToLength(slug, MAX_SLUG_LENGTH);

  if (slug.length === 0) slug = fallback;

  if (options.reserved === true && RESERVED.has(slug)) {
    slug = `${trimToLength(slug, MAX_SLUG_LENGTH - 4)}-pub`;
  }

  return slug;
}

/** `base-2`, `base-3`, ... kept within the 64-character limit. */
export function withNumericSuffix(base: string, n: number): string {
  const suffix = `-${n}`;
  const head = trimToLength(base, MAX_SLUG_LENGTH - suffix.length);
  return `${head.length > 0 ? head : "post"}${suffix}`;
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED.has(slug);
}

/**
 * Normalizes a custom publication handle input for live URL previews.
 */
export function normalizeHandleInput(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");
}

/**
 * Pure browser preview of the server's reserved-slug rule for a name-derived
 * handle. Empty input returns `""` so the form can show its own placeholder.
 */
export function slugifyHandlePreview(input: string): string {
  return slugify(input, { fallback: "", reserved: true });
}
