import { Printer } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Button", () => {
  it("renders a real button of type button by default", () => {
    const html = render(<Button>Cancel</Button>);
    expect(html).toMatch(/^<button type="button"/);
    expect(html).toContain(">Cancel</button>");
  });

  it("passes type=submit through", () => {
    expect(render(<Button type="submit">Save</Button>)).toContain(
      'type="submit"',
    );
  });

  it("is 44 px by default and 52 px at size lg", () => {
    expect(render(<Button>Skip</Button>)).toContain("h-11");
    expect(render(<Button size="lg">Skip</Button>)).toContain("h-13");
  });

  it('is 80 px at size xl, the one height of "Take photo"', () => {
    const html = render(<Button size="xl">Take photo</Button>);
    expect(html).toContain("h-20");
    expect(html).toContain('data-size="xl"');
    expect(html).not.toContain("h-13");
    expect(html).not.toContain("h-11");
  });

  it("keeps its words on one line and its height fixed unless it is told to wrap", () => {
    const html = render(<Button size="lg">Add 20 to Box 01 / B2</Button>);
    expect(html).toContain("whitespace-nowrap");
    expect(html).not.toContain("min-h-13");
    expect(html).not.toContain("whitespace-normal");
  });

  it("wraps its words when it holds a name the owner chose: the height is at least the size's, never less", () => {
    const lg = render(
      <Button size="lg" wrap>
        Add 1 to a very long name
      </Button>,
    );
    expect(lg).toContain("min-h-13");
    expect(lg).toContain("whitespace-normal");
    expect(lg).toContain("break-words");
    expect(lg).toContain("max-w-full");
    expect(lg).not.toMatch(/ h-13 /);
    expect(lg).not.toContain("whitespace-nowrap");
    const md = render(<Button wrap>Open a very long name</Button>);
    expect(md).toContain("min-h-11");
    expect(md).not.toMatch(/ h-11 /);
  });

  it("wrapped link-style buttons start their words at the left; a wrapped primary or secondary stays centred; an unwrapped one is as before", () => {
    for (const variant of ["ghost", "danger-ghost"] as const) {
      const html = render(
        <Button variant={variant} wrap href="/places/x">
          Open a very long name
        </Button>,
      );
      expect(html).toContain("justify-start");
      expect(html).toContain("text-left");
      expect(html).not.toContain("text-center");
      expect(html).not.toContain("justify-center");
    }
    for (const variant of ["primary", "secondary", "danger"] as const) {
      const html = render(
        <Button variant={variant} wrap>
          Add 20 to a very long name
        </Button>,
      );
      expect(html).toContain("justify-center");
      expect(html).toContain("text-center");
      expect(html).not.toContain("justify-start");
      expect(html).not.toContain("text-left");
    }
    const plain = render(<Button variant="ghost">Skip</Button>);
    expect(plain).toContain("justify-center");
    expect(plain).not.toContain("justify-start");
    expect(plain).not.toContain("text-left");
  });

  it("names its size in data-size, for the end-to-end height check", () => {
    expect(render(<Button>Skip</Button>)).toContain('data-size="md"');
    expect(render(<Button size="lg">Skip</Button>)).toContain('data-size="lg"');
    expect(render(<Button href="/inventory">Open</Button>)).toContain(
      'data-size="md"',
    );
  });

  it.each([
    ["primary", "bg-accent", "text-on-accent"],
    ["secondary", "border-wall", "text-ink"],
    ["ghost", "bg-transparent", "text-ink"],
    ["danger", "bg-danger-fill", "text-on-danger-fill"],
    ["danger-ghost", "bg-transparent", "text-danger-text"],
  ] as const)("%s variant uses its tokens", (variant, bg, fg) => {
    const html = render(<Button variant={variant}>Go</Button>);
    expect(html).toContain(bg);
    expect(html).toContain(fg);
  });

  it("renders as a link (an <a>) when given an href", () => {
    const html = render(<Button href="/inventory">Open item</Button>);
    expect(html).toMatch(/^<a /);
    expect(html).toContain('href="/inventory"');
    expect(html).not.toContain("<button");
  });

  it("renders an external href as a plain anchor", () => {
    const html = render(
      <Button href="https://example.com/p" target="_blank" rel="noreferrer">
        Open store page
      </Button>,
    );
    expect(html).toMatch(/^<a href="https:\/\/example.com\/p"/);
  });

  it("sets disabled on a disabled button", () => {
    const html = render(<Button disabled>Save</Button>);
    expect(html).toContain("disabled");
    expect(html).toContain("disabled:bg-surface-2");
  });

  it("a disabled link has no href and says it is disabled", () => {
    const html = render(
      <Button href="/x" disabled>
        Next
      </Button>,
    );
    expect(html).not.toContain("href=");
    expect(html).toContain('aria-disabled="true"');
  });

  it("busy is aria-disabled with aria-busy and the progress word, and is not natively disabled, so focus stays", () => {
    const html = render(
      <Button variant="primary" busy busyLabel="Printing…">
        Print label
      </Button>,
    );
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/<button[^>]*\sdisabled(=|\s|>)/);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Printing…");
    expect(html).not.toContain("Print label");
    expect(html).toContain("aria-disabled:bg-surface-2");
  });

  it("ignores the press while busy, and keeps its own handler otherwise", () => {
    const calls: string[] = [];
    const busy = Button({
      busy: true,
      onClick: () => calls.push("busy"),
      children: "Go",
    });
    const idle = Button({ onClick: () => calls.push("idle"), children: "Go" });
    let prevented = 0;
    const press = (node: unknown) =>
      (
        node as {
          props: { onClick: (event: { preventDefault(): void }) => void };
        }
      ).props.onClick({ preventDefault: () => prevented++ });
    press(busy);
    press(idle);
    expect(calls).toEqual(["idle"]);
    expect(prevented).toBe(1);
  });

  it("held ignores the press and keeps focus like busy, but keeps its label and shows no progress", () => {
    const calls: string[] = [];
    const held = Button({
      held: true,
      onClick: () => calls.push("held"),
      children: "Put here",
    });
    let prevented = 0;
    (
      held as unknown as {
        props: { onClick: (event: { preventDefault(): void }) => void };
      }
    ).props.onClick({ preventDefault: () => prevented++ });
    expect(calls).toEqual([]);
    expect(prevented).toBe(1);
    const html = render(
      <Button held busyLabel="Saving…">
        Put here
      </Button>,
    );
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain("aria-busy");
    expect(html).not.toMatch(/ disabled(=| |>)/);
    expect(html).toContain(">Put here<");
    expect(html).not.toContain("Saving");
  });

  it("a busy link is disabled as before", () => {
    const html = render(
      <Button href="/x" busy>
        Next
      </Button>,
    );
    expect(html).not.toContain("href=");
    expect(html).toContain('aria-disabled="true"');
  });

  it("a busy and disabled button is natively disabled", () => {
    expect(
      render(
        <Button busy disabled>
          Go
        </Button>,
      ),
    ).toMatch(/<button[^>]*\sdisabled/);
  });

  it("draws the leading icon decoratively at 20 px", () => {
    const html = render(<Button icon={Printer}>Print label</Button>);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('width="20"');
    expect(html).toContain("Print label");
  });
});
