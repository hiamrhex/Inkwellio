"use client";

import { useState } from "react";
import Link from "next/link";
import type { CommentDto } from "./comment-types";

const COMMENT_MAX = 2000;
const COUNTER_THRESHOLD = 1800;

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value.slice(0, 10)
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
      }).format(date);
}

interface CommentsSectionProps {
  readonly postId: string;
  readonly publicationHandle: string;
  readonly postPath: string;
  readonly viewerUserId: string | null;
  readonly publicationOwnerId: string;
  readonly locked: boolean;
  readonly initialComments: readonly CommentDto[];
}

/**
 * Plain-text discussion under an article.
 *
 * Comment bodies are rendered as text nodes ({comment.body}) and never through
 * `dangerouslySetInnerHTML`. The server escapes Markdown separately; comments
 * store no markup at all.
 */
export function CommentsSection({
  postId,
  publicationHandle,
  postPath,
  viewerUserId,
  publicationOwnerId,
  locked,
  initialComments,
}: CommentsSectionProps) {
  const [comments, setComments] = useState<readonly CommentDto[]>(initialComments);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  const signedIn = viewerUserId !== null;
  const trimmedLength = body.trim().length;
  const tooLong = body.length > COMMENT_MAX;
  const canSubmit = signedIn && !locked && trimmedLength > 0 && !tooLong && !submitting;

  async function submit(): Promise<void> {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    setStatus("");
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(postId)}/comments`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ body }),
      });
      if (!response.ok) throw new Error("Comment failed");
      const data = (await response.json()) as { comment: CommentDto };
      setComments((current) => [...current, data.comment]);
      setBody("");
      setStatus("Comment posted.");
    } catch {
      setError("We could not post that comment. Try again in a moment.");
    } finally {
      setSubmitting(false);
    }
  }

  async function remove(commentId: string): Promise<void> {
    if (deletingId !== null) return;
    setDeletingId(commentId);
    setError(null);
    setStatus("");
    try {
      const response = await fetch(
        `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
          headers: { accept: "application/json" },
        },
      );
      if (!response.ok) throw new Error("Delete failed");
      setComments((current) => current.filter((comment) => comment.id !== commentId));
      setStatus("Comment deleted.");
    } catch {
      setError("We could not delete that comment. Try again in a moment.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="comments-section" aria-labelledby="comments-heading">
      <h2 id="comments-heading" className="comments-title">
        Discussion
        {comments.length > 0 ? (
          <span className="comments-count">{comments.length}</span>
        ) : null}
      </h2>

      <p className="sr-only" role="status">
        {status}
      </p>

      {locked ? (
        <p className="comments-note">
          Comments are open to followers of @{publicationHandle}. Follow the
          publication to read and join the discussion.
        </p>
      ) : (
        <>
          <ul className="comments-list">
            {comments.map((comment) => {
              const canDelete =
                viewerUserId !== null &&
                (comment.authorUserId === viewerUserId ||
                  viewerUserId === publicationOwnerId);
              return (
                <li key={comment.id} className="comment">
                  <div className="comment-head">
                    <span className="comment-author">{comment.authorName}</span>
                    <time className="comment-date" dateTime={comment.createdAt}>
                      {dateLabel(comment.createdAt)}
                    </time>
                    {canDelete ? (
                      <button
                        type="button"
                        className="comment-delete"
                        aria-label={`Delete comment by ${comment.authorName}`}
                        disabled={deletingId !== null}
                        aria-busy={deletingId === comment.id ? true : undefined}
                        onClick={() => void remove(comment.id)}
                      >
                        {deletingId === comment.id ? "Deleting…" : "Delete"}
                      </button>
                    ) : null}
                  </div>
                  <p className="comment-body">{comment.body}</p>
                </li>
              );
            })}
          </ul>

          {comments.length === 0 ? (
            <p className="comments-empty">No comments yet. Start the discussion.</p>
          ) : null}

          {signedIn ? (
            <form
              className="comment-composer"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <label htmlFor="comment-body" className="comment-label">
                Add a comment
              </label>
              <textarea
                id="comment-body"
                className="comment-input"
                value={body}
                maxLength={COMMENT_MAX}
                rows={4}
                placeholder="Say something useful, or ask a question."
                onChange={(event) => setBody(event.target.value)}
              />
              <div className="comment-composer-foot">
                <span className="comment-counter" aria-live="polite">
                  {body.length >= COUNTER_THRESHOLD
                    ? `${body.length} / ${COMMENT_MAX}`
                    : ""}
                </span>
                <button
                  type="submit"
                  className="comment-submit"
                  disabled={!canSubmit}
                >
                  {submitting ? "Posting…" : "Post comment"}
                </button>
              </div>
              {tooLong ? (
                <p className="comment-error" role="alert">
                  Comments are limited to {COMMENT_MAX} characters.
                </p>
              ) : null}
            </form>
          ) : (
            <p className="comments-signin">
              <Link href={`/sign-in?next=${encodeURIComponent(postPath)}`}>
                Sign in to join the discussion
              </Link>
            </p>
          )}
        </>
      )}

      {error !== null ? (
        <p className="comment-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
