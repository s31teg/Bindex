import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
const tokens = JSON.parse(
  readFileSync(join(root, "design/tokens.json"), "utf8"),
) as { color: { light: Record<string, string>; dark: Record<string, string> } };

const kebab = (name: string) =>
  name.replace(/[A-Z0-9]/g, (ch) => `-${ch.toLowerCase()}`);

/** The declarations of the first :root block, and of the one inside the dark media query. */
const lightBlock = /:root\s*{([^}]*)}/.exec(css)?.[1] ?? "";
const darkBlock =
  /@media \(prefers-color-scheme: dark\)\s*{\s*:root\s*{([^}]*)}/.exec(
    css,
  )?.[1] ?? "";
const themeBlock = /@theme inline\s*{([\s\S]*?)\n}/.exec(css)?.[1] ?? "";

const declared = (block: string, name: string) =>
  new RegExp(`--${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim();

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, "");

describe("globals.css against design/tokens.json", () => {
  const names = Object.keys(tokens.color.light);

  it("has every colour token in both themes, with the token's value", () => {
    for (const name of names) {
      const variable = kebab(name);
      const light = declared(lightBlock, variable);
      const dark = declared(darkBlock, variable);
      expect(light, `--${variable} (light)`).toBeDefined();
      expect(dark, `--${variable} (dark)`).toBeDefined();
      const wantLight = tokens.color.light[name] ?? "";
      const wantDark = tokens.color.dark[name] ?? "";
      if (!wantLight.startsWith("rgba")) {
        expect(norm(light ?? ""), `--${variable} light value`).toBe(
          norm(wantLight),
        );
      }
      if (!wantDark.startsWith("rgba")) {
        expect(norm(dark ?? ""), `--${variable} dark value`).toBe(
          norm(wantDark),
        );
      }
    }
  });

  it("maps every colour token into @theme inline", () => {
    for (const name of names) {
      const variable = kebab(name);
      expect(themeBlock, `--color-${variable}`).toContain(
        `--color-${variable}: var(--${variable});`,
      );
    }
  });

  it("defines focusHalo: white in light, the dark wall colour in dark", () => {
    expect(declared(lightBlock, "focus-halo")).toBe("#ffffff");
    expect(declared(darkBlock, "focus-halo")).toBe("#0e0f12");
    expect(themeBlock).toContain("--color-focus-halo: var(--focus-halo);");
  });
});

describe("onScrim", () => {
  it("is the light #F1F1EE on the scrim in both themes", () => {
    expect(tokens.color.light.onScrim).toBe("#F1F1EE");
    expect(tokens.color.dark.onScrim).toBe("#F1F1EE");
    expect(declared(lightBlock, "on-scrim")).toBe("#f1f1ee");
    expect(declared(darkBlock, "on-scrim")).toBe("#f1f1ee");
    expect(themeBlock).toContain("--color-on-scrim: var(--on-scrim);");
  });
});

describe("the palette is closed", () => {
  it("resets Tailwind's default colours before defining the tokens", () => {
    expect(themeBlock).toContain("--color-*: initial;");
    expect(themeBlock.indexOf("--color-*: initial;")).toBeLessThan(
      themeBlock.indexOf("--color-bg:"),
    );
  });

  it("has a label-paper token that is white in both themes", () => {
    expect(declared(lightBlock, "label-paper")).toBe("#ffffff");
    // Printed paper does not follow the scheme: the dark theme states the same white.
    expect(declared(darkBlock, "label-paper")).toBe("#ffffff");
    expect(themeBlock).toContain("--color-label-paper: var(--label-paper);");
  });
});

describe("map cell focus ring", () => {
  const rule =
    /\[data-map-cell\]:focus-visible\s*{([^}]*)}/.exec(css)?.[1] ?? "";

  it("is a 3 px ring, offset 2, with a 7 px focusHalo shadow, raised above the walls", () => {
    expect(rule).toContain("outline: 3px solid var(--focus)");
    expect(rule).toContain("outline-offset: 2px");
    expect(rule).toContain("box-shadow: 0 0 0 7px var(--focus-halo)");
    expect(rule).toContain("position: relative");
    expect(rule).toContain("z-index: 1");
  });
});

/** Every .ts and .tsx file under a directory, tests and the dev gallery included or not as asked. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(path);
    }
  }
  return out;
}

describe("components carry no raw colours or palette classes (amendment 1)", () => {
  const files = [
    ...sources(join(root, "src/components")),
    ...sources(join(root, "src/app/(app)")),
    ...sources(join(root, "src/app/dev")),
  ];

  it("finds the component files", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  // A 6 or 8 digit hex, an arbitrary class like bg-[#fff], or a colour property set to a hex.
  // (A bare "#add" is an in-page anchor, not a colour.)
  const hexColour =
    /#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b|-\[#[0-9a-fA-F]{3,8}\]|(?:color|background|fill|stroke|border)\s*[:=]\s*["']?#[0-9a-fA-F]{3,8}/;

  it("writes no hex colour", () => {
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(hexColour);
    }
  });

  it("uses no Tailwind palette colour such as bg-white or text-gray-500", () => {
    const palette =
      /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration)-(?:white|black|gray|grey|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d{2,3})?\b/;
    for (const file of files) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(palette);
    }
  });
});

describe("the type roles of a map cell's size against design/tokens.json", () => {
  const roles = JSON.parse(
    readFileSync(join(root, "design/tokens.json"), "utf8"),
  ).type as Record<
    string,
    {
      size: number;
      lineHeight: number;
      weight: number;
      width: number;
      tracking: number;
      numeric: string;
    }
  >;
  const utility = (name: string) =>
    new RegExp(`@utility ${name}\\s*{([^}]*)}`).exec(css)?.[1] ?? "";

  it.each([
    ["codeStack", "type-code-stack"],
    ["codeSmall", "type-code-small"],
    ["specLarge", "type-spec-large"],
    ["monoField", "type-mono-field"],
    ["amount", "type-amount"],
  ])("%s is the utility %s, with the token's values", (token, name) => {
    const role = roles[token];
    expect(role).toBeDefined();
    const body = utility(name);
    expect(body).toContain(`font-size: ${role?.size}px;`);
    expect(body).toContain(`line-height: ${role?.lineHeight}px;`);
    expect(body).toContain(`font-weight: ${role?.weight};`);
    expect(body).toContain(`font-stretch: ${role?.width}%;`);
    expect(body).toContain("letter-spacing: 0;");
    expect(body).toContain("font-variant-numeric: tabular-nums;");
    expect(role?.tracking).toBe(0);
    expect(role?.numeric).toBe("tabular-nums");
  });

  it("keeps 12 px as the minimum for every role but codeSmall", () => {
    for (const [name, role] of Object.entries(roles)) {
      if (name === "codeSmall") expect(role.size).toBe(10);
      else expect(role.size, name).toBeGreaterThanOrEqual(12);
    }
  });
});

describe("components set no font size outside the type roles (amendment 41)", () => {
  // The development page and the label layouts draw their own sizes; everything else asks a role.
  const files = sources(join(root, "src")).filter((file) => {
    const rel = file.slice(root.length + 1).replaceAll("\\", "/");
    return (
      !rel.startsWith("src/app/dev/ui/") && !rel.startsWith("src/lib/labels/")
    );
  });
  const size =
    /text-\[[0-9.]+(?:px|rem|em)\]|\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b/;

  it("finds the source files", () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it("writes no text-[16px] and no text-sm, text-lg or the like", () => {
    const offenders = files.filter((file) =>
      size.test(readFileSync(file, "utf8")),
    );
    expect(offenders.map((file) => file.slice(root.length + 1))).toEqual([]);
  });
});

describe("the window's scroll padding", () => {
  it("is the height of the sticky desktop top bar, from the width that shows the bar", () => {
    const desktop =
      /@media \(min-width: 64rem\)\s*{\s*html\s*{([^}]*)}/.exec(css)?.[1] ?? "";
    expect(desktop.replace(/\s+/g, "")).toBe("scroll-padding-top:4rem;");
    // The bar is h-16 (4rem) and shows from lg (64rem).
    const bar = readFileSync(join(root, "src/components/top-bar.tsx"), "utf8");
    expect(bar).toContain(" h-16 ");
    const frame = readFileSync(
      join(root, "src/app/(app)/_components/app-frame.tsx"),
      "utf8",
    );
    expect(frame).toContain("hidden lg:sticky lg:top-0 lg:block");
  });

  it("is not set below that width, where no bar covers the top", () => {
    const outside = css.replace(
      /@media \(min-width: 64rem\)\s*{[\s\S]*?}\s*}/,
      "",
    );
    expect(outside).not.toContain("scroll-padding-top");
  });
});
