import { validation } from "./domain";
import {
  MAX_SLUG_LENGTH,
  RESERVED_SLUGS,
  SLUG_PATTERN,
  isReservedSlug,
  slugify,
  withNumericSuffix,
} from "./slug-rules";

/**
 * Slug generation, owned by this repository (A8).
 *
 * The pure rules live in `slug-rules.ts` so the browser preview and this
 * server parser share one reserved list and one transliteration table.
 */

export {
  MAX_SLUG_LENGTH,
  RESERVED_SLUGS,
  SLUG_PATTERN,
  isReservedSlug,
  slugify,
  withNumericSuffix,
};

const RESERVED = new Set<string>(RESERVED_SLUGS);

/** Validate a caller-supplied slug. Reserved names are valid *syntax* but not
 * valid publication addresses, so both failures are VALIDATION. */
export function parseSlug(value: string): string {
  if (value.length < 1 || value.length > MAX_SLUG_LENGTH || !SLUG_PATTERN.test(value)) {
    throw validation("A slug is 1-64 characters of a-z, 0-9 and single hyphens");
  }
  if (RESERVED.has(value)) {
    throw validation("That slug is reserved");
  }
  return value;
}
