"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface FollowButtonProps {
  readonly publicationSlug: string;
  readonly initialFollowing: boolean;
  readonly initialFollowerCount: number;
  readonly isOwner?: boolean;
  readonly viewerSignedIn?: boolean;
  /** Where to return after signing in, e.g. `/p/half-space`. */
  readonly signInNext?: string;
  readonly size?: "compact" | "default";
  /** Re-run the server render after a successful follow (unlocks the article). */
  readonly refreshOnFollow?: boolean;
}

/**
 * Follow toggle for publication headers and post gates.
 *
 * Optimistic: the label flips immediately and reverts on failure. Guests never
 * fire a request; they get the sign-in link with a `next` back to this page.
 */
export function FollowButton({
  publicationSlug,
  initialFollowing,
  initialFollowerCount,
  isOwner = false,
  viewerSignedIn = false,
  signInNext = "/feed",
  size = "default",
  refreshOnFollow = false,
}: FollowButtonProps) {
  const router = useRouter();
  const [following, setFollowing] = useState(initialFollowing);
  const [followerCount, setFollowerCount] = useState(initialFollowerCount);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  const className = size === "compact" ? "follow-button follow-button-compact" : "follow-button";

  if (isOwner) {
    return <span className="follow-quiet">Your publication</span>;
  }

  if (!viewerSignedIn) {
    return (
      <Link
        href={`/sign-in?next=${encodeURIComponent(signInNext)}`}
        className={`${className} follow-button-link`}
      >
        Follow
      </Link>
    );
  }

  async function toggle(): Promise<void> {
    if (pending) return;
    const next = !following;
    setPending(true);
    setError(false);
    setFollowing(next);
    setFollowerCount((count) => Math.max(0, count + (next ? 1 : -1)));

    try {
      const response = await fetch(
        `/api/publications/${encodeURIComponent(publicationSlug)}/follow`,
        {
          method: next ? "POST" : "DELETE",
          credentials: "same-origin",
          headers: { accept: "application/json" },
        },
      );
      if (!response.ok) throw new Error("Follow failed");
      const data = (await response.json()) as {
        following?: boolean;
        followerCount?: number;
      };
      if (typeof data.following === "boolean") setFollowing(data.following);
      if (typeof data.followerCount === "number") {
        setFollowerCount(data.followerCount);
      }
      if (refreshOnFollow && next) {
        router.refresh();
      }
    } catch {
      setFollowing(!next);
      setFollowerCount((count) => Math.max(0, count + (next ? -1 : 1)));
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="follow-button-group">
      <button
        type="button"
        className={className}
        data-following={following ? "true" : undefined}
        aria-pressed={following}
        aria-busy={pending ? true : undefined}
        disabled={pending}
        onClick={() => void toggle()}
      >
        {following ? "Following" : "Follow"}
      </button>
      <span className="follow-count" aria-live="polite">
        {followerCount} {followerCount === 1 ? "follower" : "followers"}
      </span>
      {error ? (
        <span className="follow-error" role="alert">
          Could not update follow. Try again.
        </span>
      ) : null}
    </span>
  );
}
