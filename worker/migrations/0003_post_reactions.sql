CREATE TABLE IF NOT EXISTS post_reactions (
  post_id TEXT NOT NULL,
  author_uid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, author_uid)
);

CREATE INDEX IF NOT EXISTS post_reactions_post_id_idx
  ON post_reactions (post_id);
