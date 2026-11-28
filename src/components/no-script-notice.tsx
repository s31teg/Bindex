/**
 * With scripts off, React still streams each Suspense boundary's content into
 * a hidden element at the end of the page, and only a script moves it into
 * place. Without it a page is the shell and grey blocks. This notice (rendered
 * only when scripts are off) shows those elements and drops the placeholders,
 * so a page can be read and a GET form (the inventory search) can be used.
 *
 * Tailwind's `[hidden]{display:none!important}` sits in a layer, and an
 * important rule in an earlier layer beats an unlayered one, so the rules go
 * in the first layer.
 */
const REVEAL_CSS =
  '@layer theme{div[hidden][id^="S:"]{display:block!important}[data-skeleton]{display:none!important}}';

/**
 * The reveal rules alone, for a page with no signed-in shell to hold the
 * notice (the sign-in and setup pages): with scripts off their form is shown
 * where the browser puts it, and the grey placeholder goes. `css` adds
 * page-specific rules (unlayered, so they need `!important` to beat utilities).
 */
export function NoScriptReveal({ css = "" }: { css?: string }) {
  return (
    <noscript>
      <style>{REVEAL_CSS + css}</style>
    </noscript>
  );
}

export function NoScriptNotice() {
  return (
    <noscript>
      <style>{REVEAL_CSS}</style>
      <p className="type-small m-0 border-wall border-b bg-surface px-4 py-3 text-ink">
        JavaScript is off, so this page is shown without scripts: parts that
        load after the first paint appear below the menus, and buttons that save
        changes will not work.
      </p>
    </noscript>
  );
}
