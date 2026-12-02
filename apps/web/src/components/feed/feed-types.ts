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
