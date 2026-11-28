-- The stock ledger: trigger, append-only guards and the drift view.
--
-- Every function below pins search_path, so "stock" and friends cannot be
-- resolved to a look-alike in another schema on the caller's search_path.
--
-- Design: quantity on hand ("stock") is a cache of the ledger
-- ("stock_movements"), maintained by the database itself so that the two can
-- never disagree, whichever code path (UI, REST, MCP, a script, psql) inserts
-- the movement.

-- AFTER INSERT on the ledger: apply the delta to the matching stock row in the
-- same transaction (creating the row if the item has never been here).
--
-- stock.qty has CHECK (qty >= 0). An overdraw therefore fails the UPDATE (or
-- the INSERT, for a negative first movement), which aborts the statement that
-- inserted the movement: nothing is written to either table.
--
-- This is UPDATE-then-INSERT rather than INSERT ... ON CONFLICT DO UPDATE on
-- purpose: PostgreSQL checks the CHECK constraint on the proposed insert tuple
-- before it looks for a conflict, so an upsert of a negative delta would be
-- rejected even when the row exists and has plenty of stock. The loop handles
-- two first movements for one (item, location) racing each other.
CREATE FUNCTION stock_movements_apply() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  LOOP
    UPDATE stock
    SET qty = qty + NEW.delta, updated_at = now()
    WHERE item_id = NEW.item_id AND location_id = NEW.location_id;
    IF FOUND THEN
      RETURN NULL;
    END IF;
    BEGIN
      INSERT INTO stock (item_id, location_id, qty, updated_at)
      VALUES (NEW.item_id, NEW.location_id, NEW.delta, now());
      RETURN NULL;
    EXCEPTION WHEN unique_violation THEN
      -- Another transaction created the row first; loop and update it.
    END;
  END LOOP;
END
$$;
--> statement-breakpoint

CREATE TRIGGER stock_movements_apply
AFTER INSERT ON stock_movements
FOR EACH ROW EXECUTE FUNCTION stock_movements_apply();
--> statement-breakpoint

-- Append-only: a correction is a new row with the opposite delta, so the
-- history of how a quantity came about is never rewritten. TRUNCATE is guarded
-- as well (a statement-level trigger, since TRUNCATE does not fire row
-- triggers), because it would empty the ledger and leave stock behind as drift.
-- Test code that needs a clean slate disables the TRUNCATE guard for one
-- transaction (see resetData in test/helpers/db.ts); the application never
-- truncates.
CREATE FUNCTION stock_movements_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only: % is not allowed; insert a correcting movement instead', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END
$$;
--> statement-breakpoint

CREATE TRIGGER stock_movements_no_update
BEFORE UPDATE ON stock_movements
FOR EACH ROW EXECUTE FUNCTION stock_movements_append_only();
--> statement-breakpoint

CREATE TRIGGER stock_movements_no_delete
BEFORE DELETE ON stock_movements
FOR EACH ROW EXECUTE FUNCTION stock_movements_append_only();
--> statement-breakpoint

CREATE TRIGGER stock_movements_no_truncate
BEFORE TRUNCATE ON stock_movements
FOR EACH STATEMENT EXECUTE FUNCTION stock_movements_append_only();
--> statement-breakpoint

-- Every (item, location) whose stock.qty differs from the sum of its
-- movements. A full outer join so a row missing on either side shows up: stock
-- with no movements (qty <> 0), or movements with no stock row. A stock row of
-- qty 0 with no movements ("lives here, empty") is not drift. Must always be
-- empty; tests assert it and housekeeping logs it.
CREATE VIEW stock_drift AS
SELECT
  COALESCE(s.item_id, m.item_id) AS item_id,
  COALESCE(s.location_id, m.location_id) AS location_id,
  COALESCE(s.qty, 0)::bigint AS stock_qty,
  COALESCE(m.total, 0)::bigint AS ledger_qty
FROM stock s
FULL OUTER JOIN (
  SELECT item_id, location_id, sum(delta) AS total
  FROM stock_movements
  GROUP BY item_id, location_id
) m ON m.item_id = s.item_id AND m.location_id = s.location_id
WHERE COALESCE(s.qty, 0) <> COALESCE(m.total, 0);
