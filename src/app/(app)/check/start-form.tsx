import { Button, Select } from "@/components/ui";
import type { StartPlaceOption } from "./list-data";

/**
 * Choose a place and go: a plain GET form to /check/start, so it works before
 * any script has loaded. The start page resumes a check that is already open
 * for the place.
 */
export function StartCheckForm({
  places,
}: {
  places: readonly StartPlaceOption[];
}) {
  return (
    <form action="/check/start" method="get" className="flex flex-col gap-3">
      <Select
        name="place"
        label="Place to count"
        required
        defaultValue=""
        help="Everything stored in it, and in the places inside it, is counted."
      >
        <option value="" disabled>
          Choose a place
        </option>
        {places.map((place) => (
          <option key={place.value} value={place.value}>
            {place.label} · {place.items} {place.items === 1 ? "item" : "items"}
            {place.inProgress ? " · in progress" : ""}
          </option>
        ))}
      </Select>
      <Button type="submit" variant="primary" size="lg" block>
        Start check
      </Button>
    </form>
  );
}
