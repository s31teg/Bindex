import { PageBody, PageHeader } from "@/components/page-header";
import { placeHref } from "@/components/places/model";
import { Button, EmptyState } from "@/components/ui";

/**
 * The page of a place's tool (merge or split, arrange bins) asked for a place
 * that exists but has no such grid: an organiser box has no bins, a drawer has
 * no compartments, and a box made without a grid has neither. Say what the
 * place lacks and offer the place itself, instead of "No place with that code"
 * (the place is there). A place that does not exist keeps PlaceNotFoundScreen.
 * Like that screen it is returned as a value, never thrown.
 */
export type PlaceToolScreenPlace = {
  id: string;
  code: string | null;
  name: string;
};

export function PlaceToolNotHereScreen({
  place,
  tool,
}: {
  place: PlaceToolScreenPlace;
  tool: "grid" | "bins";
}) {
  const href = placeHref(place);
  const grid = tool === "grid";
  return (
    <>
      <PageHeader
        title={grid ? "Merge or split" : "Arrange bins"}
        back={{ href, to: place.name }}
      />
      <PageBody>
        <EmptyState
          title={
            grid
              ? `${place.name} has no compartments to merge or split`
              : `${place.name} has no bins to arrange`
          }
          action={
            <Button href={href} variant="secondary">
              Open {place.name}
            </Button>
          }
        >
          {grid
            ? "Merge and split are for an organiser box with a grid."
            : "Arrange bins is for a drawer, shelf or other place with a Gridfinity grid. Add one on its page."}
        </EmptyState>
      </PageBody>
    </>
  );
}
