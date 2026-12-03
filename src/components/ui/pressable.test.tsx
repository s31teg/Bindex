import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NEW_TAB_WORDS, Pressable } from "./pressable";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Pressable: links that open a new tab", () => {
  it("says so in sr-only words after the children when it has no aria-label", () => {
    const html = render(
      <Pressable href="https://shop.example.com/p" target="_blank">
        Open store page
      </Pressable>,
    );
    expect(html).toContain(
      `Open store page<span class="sr-only">${NEW_TAB_WORDS}</span>`,
    );
  });

  it("appends the words to an aria-label it has", () => {
    const html = render(
      <Pressable
        href="https://shop.example.com/p"
        target="_blank"
        aria-label="Reorder: open the store page"
      >
        x
      </Pressable>,
    );
    expect(html).toContain(
      'aria-label="Reorder: open the store page (opens in a new tab)"',
    );
    expect(html).not.toContain("sr-only");
  });

  it("an in-app link with target _blank says so too", () => {
    const html = render(
      <Pressable href="/media/x/full.jpg" target="_blank">
        Open full size
      </Pressable>,
    );
    expect(html).toContain("(opens in a new tab)");
  });

  it("a link in the same tab says nothing", () => {
    const html = render(<Pressable href="/inventory">Inventory</Pressable>);
    expect(html).not.toContain("new tab");
    expect(html).not.toContain("sr-only");
  });

  it("the words are the ones the contract names", () => {
    expect(NEW_TAB_WORDS).toBe(" (opens in a new tab)");
  });
});

describe("Pressable: in-app links", () => {
  it("accept replace, scroll and onNavigate without writing them as attributes", () => {
    const html = render(
      <Pressable
        href="/inventory"
        replace
        scroll={false}
        onNavigate={() => {}}
        aria-label="Close details"
      >
        x
      </Pressable>,
    );
    expect(html).toMatch(/^<a /);
    expect(html).toContain('href="/inventory"');
    expect(html).toContain('aria-label="Close details"');
    expect(html).not.toContain("replace");
    expect(html).not.toContain("onNavigate");
    expect(html).not.toContain("scroll");
  });

  it("an external link does not pass them to the <a>", () => {
    const html = render(
      <Pressable
        href="https://shop.example.com/p"
        replace
        onNavigate={() => {}}
      >
        x
      </Pressable>,
    );
    expect(html).not.toContain("replace");
    expect(html).not.toContain("onNavigate");
  });

  it("a disabled link has no href", () => {
    const html = render(
      <Pressable href="/x" disabled replace>
        x
      </Pressable>,
    );
    expect(html).not.toContain("href=");
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain("replace");
  });
});

describe("Pressable: buttons", () => {
  it("is a real button of type button, or the type it is given", () => {
    expect(render(<Pressable>Go</Pressable>)).toMatch(/^<button type="button"/);
    expect(render(<Pressable type="submit">Go</Pressable>)).toContain(
      'type="submit"',
    );
  });
});
