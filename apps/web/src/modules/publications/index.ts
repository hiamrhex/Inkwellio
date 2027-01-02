/**
 * Public API of the publications module.
 *
 * `publications` is the lower-level module of the two: the posts schema imports
 * this table, so the shared domain primitives live here and posts re-exports
 * them. No import here may reach into `modules/posts`.
 */
export {
  MAX_SLUG_LENGTH,
  RESERVED_SLUGS,
  SLUG_PATTERN,
  isReservedSlug,
  normalizeHandleInput,
  slugify,
  slugifyHandlePreview,
  withNumericSuffix,
} from "./slug-rules";
export {
  ServiceError,
  conflict,
  forbidden,
  isServiceError,
  notFound,
  pgCode,
  queryable,
  requireActor,
  row,
  rows,
  runInTransaction,
  toDate,
  toNumber,
  validation,
  type Actor,
  type Db,
  type Executor,
  type Queryable,
  type ServiceErrorCode,
} from "./domain";
export { parseSlug } from "./slugs";
export { ensurePublication, type EnsurePublicationInput, type Publication } from "./service";
export {
  getPublicationById,
  getPublicationBySlug,
  type PublicationSummary,
} from "./reads";
export {
  getOwnedPublication,
  getPublicationDefaultVisibilityForOwner,
  listPublicationsForOwner,
  type PublicationDefaultVisibility,
} from "./owner-reads";
export { parsePublicationBio, parsePublicationName } from "./validation";
