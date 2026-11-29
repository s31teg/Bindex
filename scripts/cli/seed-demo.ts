import { count, eq, inArray } from "drizzle-orm";
import { generateCode } from "@/lib/codes";
import { passwordSchema, usernameSchema } from "@/server/auth/credentials";
import { hashPassword } from "@/server/auth/passwords";
import { isSetupRequired } from "@/server/auth/setup";
import {
  items,
  locations,
  publicCodes,
  stockMovements,
  users,
} from "@/server/db/schema";
import type { Database } from "@/server/db/types";
import { ConflictError, validationFromZod } from "@/server/errors";
import { createItem } from "@/server/services/items";
import {
  createBox,
  createLocation,
  type Location,
  mergeCompartments,
} from "@/server/services/locations";
import { getPublicBaseUrl, setSetting } from "@/server/services/settings";

/**
 * Demo data: exactly the sample data of design/screens.md, written through the
 * services so short codes, the ledger and stock are consistent. Everything is
 * created in one transaction, so a failure leaves nothing behind.
 *
 * Supplier links point at https://store.example.com, never at a real shop.
 */

export const DEMO_BASE_URL = "https://bindex.example.com";
const ACTOR = "cli:seed-demo";
const STORE = "https://store.example.com/products";

export type SeedOptions = {
  /** Seed even though items exist. */
  force?: boolean;
  /** Also create an owner account. For local demonstrations only. */
  withUser?: { username: string; password: string };
  /** The environment's PUBLIC_BASE_URL, which counts as "set". */
  env?: { PUBLIC_BASE_URL?: string };
  /** The moment "Today" refers to in the movement history. Tests pass a fixed one. */
  now?: Date;
};

export type SeedSummary = {
  places: number;
  parts: number;
  tools: number;
  stockRows: number;
  supplierLinks: number;
  /** Units of stock put on the shelves (the sum of the opening quantities). */
  units: number;
  publicBaseUrl: "set" | "kept";
  user: string | null;
};

type PartSpec = {
  name: string;
  spec: string;
  material: string;
  category?: string;
  qty: number;
  min: number;
  box: "Box 01" | "Box 02" | "Box 03";
  cell: string;
  /** The item's public short code, when design/screens.md fixes it. */
  code?: string;
  /**
   * The ledger that adds up to `qty`, oldest first, when design/screens.md
   * shows it. `daysAgo` counts back from the seeding moment.
   */
  history?: readonly {
    delta: number;
    reason: "count" | "receive" | "consume";
    daysAgo: number;
  }[];
  supplier?: {
    code: string;
    packQty: number;
    productName: string;
    slug: string;
  };
};

const PARTS: readonly PartSpec[] = [
  {
    name: "Heat-set insert",
    spec: "M3×5×4",
    material: "Brass",
    category: "Inserts",
    qty: 132,
    min: 20,
    box: "Box 01",
    cell: "B2",
    // design/screens.md: "Counted 116 · 2 Nov", "+20 received · 12 Nov",
    // "−4 used · Today"; 116 + 20 − 4 = 132. Today is 27 Nov there.
    code: "7K2Q9X",
    history: [
      { delta: 116, reason: "count", daysAgo: 25 },
      { delta: 20, reason: "receive", daysAgo: 15 },
      { delta: -4, reason: "consume", daysAgo: 0 },
    ],
    supplier: {
      code: "AB012",
      packQty: 20,
      productName: "Round Threaded Brass Heat-Insert Nut",
      slug: "round-threaded-brass-heat-insert-nut",
    },
  },
  {
    name: "Heat-set insert",
    spec: "M2×3.5×4",
    material: "Brass",
    category: "Inserts",
    qty: 20,
    min: 20,
    box: "Box 01",
    cell: "B1",
    supplier: {
      code: "AB009",
      packQty: 20,
      productName: "Round Threaded Brass Heat-Insert Nut M2",
      slug: "heat-set-insert-m2",
    },
  },
  {
    name: "Socket cap screw",
    spec: "M3×23",
    material: "Steel",
    qty: 6,
    min: 10,
    box: "Box 02",
    cell: "A1",
    supplier: {
      code: "AA003",
      packQty: 10,
      productName: "Hex Socket Cap Screw M3x23",
      slug: "socket-cap-screw-m3x23",
    },
  },
  {
    name: "Button head screw",
    spec: "M3×12",
    material: "Steel",
    qty: 0,
    min: 20,
    box: "Box 02",
    cell: "C2",
  },
  {
    name: "Hex nut",
    spec: "M3",
    material: "Steel",
    qty: 210,
    min: 50,
    box: "Box 01",
    cell: "D1",
  },
  {
    name: "Disc magnet",
    spec: "6×3 mm",
    material: "N52",
    qty: 38,
    min: 10,
    box: "Box 03",
    cell: "A1",
  },
  {
    name: "Ball bearing",
    spec: "608-2RS",
    material: "Steel",
    qty: 6,
    min: 4,
    box: "Box 03",
    cell: "C2",
  },
];

const TOOLS: readonly { name: string; drawer: number }[] = [
  { name: "2.5 mm hex driver", drawer: 2 },
  { name: "3 mm hex driver", drawer: 2 },
  { name: "T10 Torx driver", drawer: 2 },
  { name: "Flush cutters", drawer: 3 },
  { name: "Digital calipers 150 mm", drawer: 4 },
];

const DRAWERS = ["Drivers", "Hex & Torx", "Pliers & cutters", "Measuring"];

/** The owner account's inputs, checked before anything is written. */
export function checkDemoUser(input: { username: string; password: string }): {
  username: string;
  password: string;
} {
  const username = usernameSchema.safeParse(input.username);
  if (!username.success) throw validationFromZod(username.error);
  const password = passwordSchema.safeParse(input.password);
  if (!password.success) throw validationFromZod(password.error);
  return { username: username.data, password: password.data };
}

/**
 * Gives an item the public code that design/screens.md fixes. Should another
 * row already hold it (a one-in-a-billion draw), that row gets a new code.
 */
async function assignDemoCode(
  db: Database,
  itemId: string,
  code: string,
): Promise<void> {
  const [holder] = await db
    .select({ code: publicCodes.code })
    .from(publicCodes)
    .where(eq(publicCodes.code, code));
  if (holder) {
    let replacement = generateCode();
    while (
      (
        await db
          .select({ code: publicCodes.code })
          .from(publicCodes)
          .where(eq(publicCodes.code, replacement))
      ).length > 0
    ) {
      replacement = generateCode();
    }
    await db
      .update(publicCodes)
      .set({ code: replacement })
      .where(eq(publicCodes.code, code));
  }
  await db
    .update(publicCodes)
    .set({ code })
    .where(eq(publicCodes.itemId, itemId));
}

export async function seedDemo(
  db: Database,
  options: SeedOptions = {},
): Promise<SeedSummary> {
  const owner = options.withUser ? checkDemoUser(options.withUser) : null;
  const passwordHash = owner ? await hashPassword(owner.password) : null;

  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ n: count() }).from(items);
    if ((existing?.n ?? 0) > 0 && !options.force) {
      throw new ConflictError(
        `The database already has ${existing?.n} item(s). Seeding demo data would mix it with your own; run it on an empty database, or pass --force if you are sure.`,
      );
    }
    if (owner && passwordHash) {
      // One owner per instance, as setup-code and /setup assume.
      if (!(await isSetupRequired(tx))) {
        throw new ConflictError(
          "An account already exists, so --with-user would add a second owner. Leave the option out, or to regain access to the existing account run: reset-password <username>",
        );
      }
    }

    let places = 0;
    const place = async (
      kind: Parameters<typeof createLocation>[1]["kind"],
      name: string,
      parentId: string,
      notes?: string,
    ): Promise<Location> => {
      places += 1;
      return createLocation(tx, { kind, name, parentId, notes });
    };
    const room = async (name: string): Promise<Location> => {
      places += 1;
      return createLocation(tx, { kind: "room", name });
    };
    const box = async (
      name: string,
      notes: string,
      cols: number,
      rows: number,
      parentId: string,
    ) => {
      const created = await createBox(tx, {
        parentId,
        name,
        notes,
        rows,
        cols,
      });
      places += 1 + created.compartments.length;
      return created;
    };

    // --- Places ------------------------------------------------------------
    const office = await room("Office");
    const shelfA = await place("shelf", "Shelf A", office.id);
    const boxes = {
      "Box 01": await box("Box 01", "Inserts & nuts", 6, 4, shelfA.id),
      "Box 02": await box("Box 02", "M3 screws", 6, 4, shelfA.id),
      "Box 03": await box("Box 03", "Magnets & bearings", 4, 3, shelfA.id),
    };
    // Box 01 keeps one large compartment, E3-F4 (columns E-F, rows 3-4), made
    // the way a box was merged before cells were hidden: the other three cells
    // are deleted with their codes. That is the case design-spec amendment 36
    // (section 3.6) and screens.md frame A8 draw: splitting it makes new cells
    // with new codes. The merge itself hides them, so they are removed here,
    // while nothing has ever used them.
    const merged = await mergeCompartments(
      tx,
      boxes["Box 01"].box.id,
      { rowIdx: 2, colIdx: 4, rowSpan: 2, colSpan: 2 },
      ACTOR,
    );
    const hiddenIds = merged.hidden.map((cell) => cell.id);
    await tx
      .delete(publicCodes)
      .where(inArray(publicCodes.locationId, hiddenIds));
    await tx.delete(locations).where(inArray(locations.id, hiddenIds));
    places -= 3;

    const garage = await room("Garage");
    const cabinet = await place("cabinet", "Tool cabinet", garage.id);
    const drawers: Location[] = [];
    for (const [index, purpose] of DRAWERS.entries()) {
      drawers.push(
        await place("drawer", `Drawer ${index + 1}`, cabinet.id, purpose),
      );
    }
    await place("shelf", "Wall rack", garage.id);

    // --- Parts -------------------------------------------------------------
    let units = 0;
    let supplierLinks = 0;
    const now = options.now ?? new Date();
    for (const part of PARTS) {
      const cell = boxes[part.box].compartments.find(
        (c) => c.name === part.cell,
      );
      if (!cell) throw new Error(`${part.box} has no compartment ${part.cell}`);
      const created = await createItem(
        tx,
        {
          kind: "part",
          name: part.name,
          spec: part.spec,
          material: part.material,
          category: part.category ?? null,
          minQty: part.min,
          // With a history the ledger below supplies the quantity.
          placement: {
            locationId: cell.id,
            quantity: part.history ? 0 : part.qty,
          },
          ...(part.supplier
            ? {
                supplier: {
                  supplier: "Bambu Lab",
                  productName: part.supplier.productName,
                  productCode: part.supplier.code,
                  url: `${STORE}/${part.supplier.slug}`,
                  packQty: part.supplier.packQty,
                },
              }
            : {}),
        },
        ACTOR,
      );
      if (part.history) {
        const total = part.history.reduce((sum, move) => sum + move.delta, 0);
        if (total !== part.qty) {
          throw new Error(`${part.name} ${part.spec}: history is ${total}`);
        }
        // The ledger is append-only and the trigger keeps stock in step, so
        // dated movements go in directly, oldest first.
        for (const move of part.history) {
          await tx.insert(stockMovements).values({
            itemId: created.id,
            locationId: cell.id,
            delta: move.delta,
            reason: move.reason,
            actor: ACTOR,
            createdAt: new Date(now.getTime() - move.daysAgo * 86_400_000),
          });
        }
      }
      if (part.code) await assignDemoCode(tx, created.id, part.code);
      units += part.qty;
      if (part.supplier) supplierLinks += 1;
    }

    // --- Tools -------------------------------------------------------------
    for (const tool of TOOLS) {
      const drawer = drawers[tool.drawer - 1];
      if (!drawer) throw new Error(`no drawer ${tool.drawer}`);
      await createItem(
        tx,
        {
          kind: "tool",
          name: tool.name,
          placement: { locationId: drawer.id, quantity: 1 },
        },
        ACTOR,
      );
      units += 1;
    }

    // --- Settings and account ------------------------------------------------
    let publicBaseUrl: SeedSummary["publicBaseUrl"] = "kept";
    const env = { PUBLIC_BASE_URL: options.env?.PUBLIC_BASE_URL };
    if ((await getPublicBaseUrl(tx, env)) === null) {
      await setSetting(tx, "publicBaseUrl", DEMO_BASE_URL);
      publicBaseUrl = "set";
    }
    if (owner && passwordHash) {
      await tx.insert(users).values({ username: owner.username, passwordHash });
    }

    return {
      places,
      parts: PARTS.length,
      tools: TOOLS.length,
      stockRows: PARTS.length + TOOLS.length,
      supplierLinks,
      units,
      publicBaseUrl,
      user: owner?.username ?? null,
    };
  });
}
