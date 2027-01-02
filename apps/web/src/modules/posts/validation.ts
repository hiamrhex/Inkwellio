import { validation } from "./errors";
import {
  BODY_MAX_BYTES,
  TITLE_MAX,
  bodyValidationMessage,
  byteLength,
  titleValidationMessage,
} from "./input-rules";

/**
 * Input limits from A8, enforced in the service as well as the database.
 * The shared rules live in `input-rules.ts` so the studio editor previews the
 * exact verdict these parsers return.
 */

export { BODY_MAX_BYTES, TITLE_MAX, byteLength };

export function parseTitle(value: string): string {
  const message = titleValidationMessage(value);
  if (message !== null) throw validation(message);
  return value;
}

export function parseBodyMarkdown(value: string): string {
  const message = bodyValidationMessage(value);
  if (message !== null) throw validation(message);
  return value;
}
