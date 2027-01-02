/**
 * Client-safe topic selection ceiling (ADR-012), owned by the topics module.
 * The server assignment service and the studio editor both call this rule.
 */
export const MAX_POST_TOPICS = 3;

export function toggleTopicSelection(
  selected: readonly string[],
  slug: string,
  maxTopics = MAX_POST_TOPICS,
): { readonly next: string[]; readonly atLimit: boolean } {
  if (selected.includes(slug)) {
    return {
      next: selected.filter((item) => item !== slug),
      atLimit: false,
    };
  }
  if (selected.length >= maxTopics) {
    return {
      next: [...selected],
      atLimit: true,
    };
  }
  return {
    next: [...selected, slug],
    atLimit: false,
  };
}
