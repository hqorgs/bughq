-- qb:generated
-- Uploaded profile photos. The bytes live in Postgres rather than on disk
-- because a deploy replaces the app directory: a file written next to the code
-- would vanish on the next push. The client crops and shrinks the image to
-- 256x256 before sending it, so a row is tens of kilobytes, and the server caps
-- it at 512 KiB regardless.
--
-- A table of its own rather than a users column: users is the framework's
-- model-derived table, and a hand-added column there is one the migration
-- generator would try to reconcile. One row per user; replacing a photo is an
-- upsert, removing it is a delete, and deleting the user takes the row with it.
CREATE TABLE IF NOT EXISTS "user_avatars" (
  "user_id"    bigint      PRIMARY KEY REFERENCES "users" ("id") ON DELETE CASCADE,
  "mime"       varchar(32) NOT NULL,
  "data"       bytea       NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT NOW()
)
