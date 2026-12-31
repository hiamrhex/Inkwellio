export type FeedTabDto = "for_you" | "following" | "latest";

export interface FeedTopicDto {
  readonly slug: string;
  readonly name: string;
}

export interface FeedPostDto {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly excerpt: string;
  readonly publishedAt: string;
  readonly visibility: "public" | "followers_only";
  readonly locked: boolean;
  readonly accessReason: "followers_only" | null;
  readonly topics: readonly FeedTopicDto[];
  readonly commentCount: number;
  readonly publication: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly isFollowing: boolean;
    readonly followerCount: number;
  };
}

export interface FeedPreferencesDto {
  readonly topicSlugs: readonly string[];
  readonly defaultTab: FeedTabDto;
}

export const FEED_TABS: ReadonlyArray<{
  readonly key: FeedTabDto;
  readonly label: string;
}> = [
  { key: "for_you", label: "For you" },
  { key: "following", label: "Following" },
  { key: "latest", label: "Latest" },
];

export function resolveFeedView(
  rawTab: unknown,
  rawTopic: unknown,
  defaultTab: FeedTabDto,
) {
  const tab = FEED_TABS.find((item) => item.key === rawTab)?.key ?? defaultTab;
  const topic = typeof rawTopic === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(rawTopic)
    && rawTopic.length <= 64 ? rawTopic : "";
  return { tab, topic };
}
