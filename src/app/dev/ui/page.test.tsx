import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { BusyPrintButton, BusyTestButton } from "./interactive";

/**
 * /dev/ui is a server component. A Button that is busy or held attaches a
 * click handler (it ignores the press), and a server component cannot pass a
 * function to a client one: `next dev` answers 500. Those buttons live in
 * interactive.tsx, which is a client module.
 */
const SERVER_PAGES = ["page.tsx", "composites.tsx"];
const CLIENT_ONLY = new Set(["busy", "held", "onClick"]);

function offenders(file: string): string[] {
  const text = readFileSync(join(__dirname, file), "utf8");
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    const element = ts.isJsxElement(node)
      ? node.openingElement
      : ts.isJsxSelfClosingElement(node)
        ? node
        : null;
    if (element && element.tagName.getText(source) === "Button") {
      for (const attribute of element.attributes.properties) {
        if (
          ts.isJsxAttribute(attribute) &&
          CLIENT_ONLY.has(attribute.name.getText(source))
        ) {
          const { line } = source.getLineAndCharacterOfPosition(
            attribute.getStart(source),
          );
          found.push(`${file}:${line + 1} ${attribute.name.getText(source)}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("the development page /dev/ui", () => {
  it.each(
    SERVER_PAGES,
  )("%s passes no busy, held or onClick to a Button", (file) => {
    expect(offenders(file)).toEqual([]);
  });

  it("draws the busy Print label button from a client module", () => {
    const html = renderToStaticMarkup(<BusyPrintButton />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Printing…");
  });

  it("draws the busy Test button from a client module", () => {
    const html = renderToStaticMarkup(<BusyTestButton />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Testing…");
  });
});
