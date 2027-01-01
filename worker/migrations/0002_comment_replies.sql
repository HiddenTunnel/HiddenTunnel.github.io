ALTER TABLE post_comments ADD COLUMN parent_comment_id TEXT;

CREATE INDEX IF NOT EXISTS post_comments_parent
  ON post_comments (post_id, parent_comment_id, created_at ASC, id ASC);
