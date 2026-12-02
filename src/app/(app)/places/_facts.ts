import "server-only";
import type { ItemKind } from "@/lib/domain";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import type { Database } from "@/server/db/types";
import { getItemSummaries } from "@/server/services/items";

/** Item ids to their short code, unit, kind, material and chosen picture, for links, quantities, label titles and pictures. */
export async function itemFacts(
  db: Database,
  itemIds: readonly string[],
): Promise<
  Map<
    string,
    {
      code: string | null;
      unit: string;
      kind: ItemKind;
      material: string | null;
      pictureChoice: PictureChoice | null;
    }
  >
> {
  const found = await getItemSummaries(db, [...new Set(itemIds)]);
  return new Map(
    found.map((item) => [
      item.id,
      {
        code: item.code,
        unit: item.unit,
        kind: item.kind,
        material: item.material,
        pictureChoice: item.pictureChoice,
      },
    ]),
  );
}
