# Worker post comments

This adds comments without changing the existing `POSTS_KV` post store or the
existing post endpoints. Deploy the updated Worker only after reviewing and
testing it against the Cloudflare account's current bindings.

## Required Cloudflare configuration

- Keep the existing `POSTS_KV` binding and its current namespace.
- Create a Cloudflare D1 database and bind it to the Worker as `COMMENTS_DB`.
- Set `FIREBASE_PROJECT_ID` to `urbannoir-13ce8`.
- Set `DEVELOPER_UID` to the authorized developer's Firebase UID.
- Keep existing Telegram secrets and channel configuration unchanged.
- Apply `migrations/0001_post_comments.sql` and then
  `migrations/0002_comment_replies.sql` and
  `migrations/0003_post_reactions.sql` to the D1 database before deploying the
  Worker source. The second migration adds one-level comment replies; the third
  stores post reactions and their counts without exposing reactor identities.

The Worker source in `index.js` is based on the source pasted for this task.
The deployment configuration and live resource identifiers were not supplied;
do not use guessed namespace IDs or deploy until the account's existing
Cloudflare bindings have been confirmed.

## API

- `GET /posts/:postId/comments?limit=20&cursor=...` lists comments and returns
  `comments` and `comment_count`.
- `GET /posts/:postId/reactions` returns the public reaction count and, for an
  authenticated viewer, whether they have reacted.
- `PUT` and `DELETE /posts/:postId/reactions` add or remove the authenticated
  viewer's reaction.
- `POST /posts/:postId/comments` creates a comment. JSON body: `{ "text":
  "...", "requestId": "client-generated-unique-value",
  "parentCommentId": "optional-top-level-comment-id" }`. Omit or set
  `parentCommentId` to `null` for a top-level comment. Requires a Firebase ID
  token in `Authorization: Bearer ...`.
- `PATCH /posts/:postId/comments/:commentId` edits the comment body. JSON body:
  `{ "text": "..." }`. Requires the comment author's Firebase ID token.
- `DELETE /posts/:postId/comments/:commentId` deletes a comment. Requires the
  author's token, the post owner's token, or the configured developer token.

Comment text is public to read, but commenter names and UIDs are returned only
to the configured developer. Other viewers receive anonymous comments; an
authenticated author receives only an `is_author` flag to support editing
their own comments. Post author display remains unchanged. The server verifies
Firebase ID token signatures and project claims for all writes. Comment and
reaction counts are calculated from D1 rather than maintained as race-prone
counters.
