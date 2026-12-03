import { useLayoutEffect, useRef } from "react";

/**
 * The value an address's query names: the first `name` in "?cell=A1&hidden=X"
 * ("A1" for "cell"), or null when there is none or it is empty. The server reads
 * the first one too.
 */
export function addressValue(search: string, name: string): string | null {
  const value = new URLSearchParams(search).get(name)?.trim();
  return value ? value : null;
}

/**
 * A page that shows one thing chosen (a box's compartment, a drawer's bin) shows
 * the one its ADDRESS names, and an address that names none shows none chosen.
 * A tap writes the choice into the address without a page load, so the address is
 * where the choice lives: after Back it names the one chosen last, and after a
 * link or a scanned label it names that label's.
 *
 * `server` is the value the server drew the page with. It is not the choice: the
 * router keeps pages and shows one again for a later address (Back, a scanned
 * label of a compartment the page was first loaded with), and then it is stale.
 * What a shown page can trust is the address of the entry it is shown at, which
 * `window.location` holds when the layout effects run: they run when the page is
 * drawn the first time and again each time the router shows it, before it is
 * painted, so the stale choice is never seen. `follow` receives what the
 * address names (null for none).
 */
export function useAddressChoice(
  name: string,
  server: string | null,
  follow: (named: string | null) => void,
): void {
  const latest = useRef(follow);
  useLayoutEffect(() => {
    latest.current = follow;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `server` only says a new page came; the address is what is read
  useLayoutEffect(() => {
    latest.current(addressValue(window.location.search, name));
  }, [name, server]);
}
