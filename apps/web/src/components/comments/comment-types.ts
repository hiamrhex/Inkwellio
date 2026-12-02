export interface CommentDto {
  readonly id: string;
  readonly postId: string;
  readonly authorUserId: string;
  readonly authorName: string;
  readonly body: string;
  readonly createdAt: string;
}
