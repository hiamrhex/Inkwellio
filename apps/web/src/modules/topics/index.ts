/**
 * Public API of the topics module.
 */
export { postTopics, topics } from "./schema";
export {
  SEED_TOPICS,
  seedTopics,
  type SeedTopicInput,
  type TopicRecord,
} from "./seed";
export {
  TOPIC_PAGE_SIZE_DEFAULT,
  TOPIC_PAGE_SIZE_MAX,
  fetchTopicPublishedPage,
  getTopicBySlug,
  listTopics,
  normalizeTopicSlug,
  parseTimestamp,
  validateFeedPagination,
  type TopicFeedPage,
  type TopicPostItem,
  type TopicSummary,
} from "./reads";
export {
  setPostTopics,
  type AssignedTopic,
  type SetPostTopicsInput,
  type SetPostTopicsResult,
} from "./service/assign";
export {
  MAX_POST_TOPICS,
  toggleTopicSelection,
} from "./topic-selection";
