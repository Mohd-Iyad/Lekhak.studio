-- Version 2: front and back matter element kinds (title page, copyright, dedication, ...).
-- Additive only. Existing rows keep NULL, which means an ordinary titled section.
-- Never edit this file after a release; add a new numbered migration instead.

ALTER TABLE sections ADD COLUMN matter_kind TEXT;
