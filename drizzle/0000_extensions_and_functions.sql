-- Extensions and immutable helper functions.
--
-- This migration deliberately runs BEFORE the table migration: generated
-- columns on "items" call the functions below, and a generated column may only
-- use IMMUTABLE functions.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint

-- Canonical form of a size specification, for matching "M3 x 5 x 4",
-- "m3×5×4" and "M3*5*4" to one another: whitespace removed, ASCII letters
-- lower-cased, and the multiplication signs "×", "X" and "*" mapped to "x".
--
-- Lower-casing is deliberately ASCII-only. PostgreSQL's lower() follows the
-- database's LC_CTYPE (in a 'C' database it leaves "Ø" and "Ä" alone), while
-- JavaScript's toLowerCase() always folds them, so the two would disagree on a
-- server created with another locale. translate() is locale-independent. The
-- whitespace class is spelled out for the same reason (rather than \s).
-- src/lib/spec.ts normaliseSpec() implements the same rules; a database test
-- keeps the two in agreement, including on a 'C'-locale database.
CREATE FUNCTION bindex_spec_norm(spec text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT translate(
    regexp_replace(spec, '[ \t\n\r\f\v   ]', '', 'g'),
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ×*',
    'abcdefghijklmnopqrstuvwxyzxx'
  )
$$;
--> statement-breakpoint

-- array_to_string() is only STABLE, which a generated column rejects. For text
-- arrays its result never depends on session settings, so a wrapper declared
-- IMMUTABLE is safe.
CREATE FUNCTION bindex_array_text(parts text[]) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT array_to_string(parts, ' ')
$$;
