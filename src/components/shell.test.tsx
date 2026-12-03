import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The top bar's live search reads the router; a static render has none.
vi.mock("next/navigation", () => ({
  usePathname: () => "/inventory",
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));

import { ActionBar } from "./action-bar";
import { DetailDock, DetailPanel } from "./detail-panel";
import {
  hideTabBarForPath,
  SETTINGS_ITEMS,
  SIDEBAR_ITEMS,
  settingsForPath,
  sidebarForPath,
  TAB_ITEMS,
  tabForPath,
  topBarAddVariantForPath,
  topBarSearchForPath,
} from "./nav-items";
import { PageBody, PageHeader } from "./page-header";
import { PhoneHeader } from "./phone-header";
import { SettingsNav } from "./settings-nav";
import { Sidebar } from "./sidebar";
import { TabBar } from "./tab-bar";
import { TopBar } from "./top-bar";
import { Button } from "./ui";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("TabBar", () => {
  it("lists Inventory, Places, Scan, Check, More in that order", () => {
    const html = render(<TabBar active="inventory" />);
    const order = ["Inventory", "Places", "Scan", "Check", "More"].map((w) =>
      html.indexOf(`</span>${w}</a>`),
    );
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(TAB_ITEMS.map((t) => t.href)).toEqual([
      "/inventory",
      "/places",
      "/scan",
      "/check",
      "/more",
    ]);
  });

  it("marks only the active tab with aria-current and an ink block", () => {
    const html = render(<TabBar active="places" />);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(
      /aria-current="page"[^>]*href="\/places"|href="\/places"[^>]*aria-current="page"/,
    );
    expect(html.match(/bg-inverse/g)).toHaveLength(1);
  });

  it("draws Scan outlined while inactive and filled when active", () => {
    const inactive = render(<TabBar active="inventory" />);
    expect(inactive).toContain("border border-wall");
    const active = render(<TabBar active="scan" />);
    expect(active).not.toContain("border border-wall");
    expect(active.match(/bg-inverse/g)).toHaveLength(1);
  });

  it("has no active tab when none applies", () => {
    expect(render(<TabBar active={null} />)).not.toContain("aria-current");
  });

  it("is 64 px tall plus the bottom safe-area inset, with 44 px targets", () => {
    const html = render(<TabBar active={null} />);
    expect(html).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(html).toContain("h-16");
    expect(html).toContain("min-w-11");
    expect(html).toContain('aria-label="Main"');
  });
});

describe("nav-items", () => {
  it("maps paths to tabs, with Labels, Reorder and Settings under More", () => {
    expect(tabForPath("/inventory")).toBe("inventory");
    expect(tabForPath("/inventory/new")).toBe("inventory");
    expect(tabForPath("/i/7K2Q9X")).toBe("inventory");
    expect(tabForPath("/i/7K2Q9X/edit")).toBe("inventory");
    expect(sidebarForPath("/i/7K2Q9X")).toBe("inventory");
    expect(tabForPath("/places/box-01")).toBe("places");
    expect(tabForPath("/scan")).toBe("scan");
    expect(tabForPath("/check")).toBe("check");
    expect(tabForPath("/labels")).toBe("more");
    expect(tabForPath("/reorder")).toBe("more");
    expect(tabForPath("/settings/printer")).toBe("more");
    expect(tabForPath("/inventoryx")).toBeNull();
    expect(tabForPath("/login")).toBeNull();
  });

  it("maps paths to sidebar items and settings sections", () => {
    expect(sidebarForPath("/check")).toBe("check");
    expect(sidebarForPath("/settings/api")).toBe("settings");
    expect(sidebarForPath("/more")).toBeNull();
    expect(settingsForPath("/settings/api")).toBe("api");
    expect(settingsForPath("/settings/reorder")).toBe("reorder");
    expect(settingsForPath("/settings")).toBeNull();
  });

  it("orders the sidebar as Inventory, Places, Stock check, Labels, Reorder, Settings", () => {
    expect(SIDEBAR_ITEMS.map((i) => i.label)).toEqual([
      "Inventory",
      "Places",
      "Stock check",
      "Labels",
      "Reorder",
      "Settings",
    ]);
    expect(SETTINGS_ITEMS.map((i) => i.label)).toEqual([
      "Printer",
      "Label settings",
      "Reorder settings",
      "API & MCP",
      "Account",
    ]);
  });
});

describe("Sidebar", () => {
  it("is 240 px wide with the lockup and six 44 px links", () => {
    const html = render(<Sidebar active="places" />);
    expect(html).toContain("w-60");
    expect(html).toContain('aria-label="Bindex"');
    expect(html.match(/h-11 items-center gap-3/g)).toHaveLength(6);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain("bg-inverse");
  });
});

describe("TopBar", () => {
  it("has a labelled search, the printer slot and the Add item button", () => {
    const html = render(
      <TopBar printer={<span>printer-slot</span>} addVariant="primary" />,
    );
    expect(html).toContain("<search");
    expect(html).toContain('name="q"');
    expect(html).toContain("Search inventory");
    expect(html).toContain("printer-slot");
    expect(html).toContain("Add item");
    expect(html).toContain("bg-accent");
    expect(html).toContain("h-16");
    expect(html).toContain("h-12");
  });

  it("makes Add item secondary by default, so a page keeps the one primary", () => {
    const html = render(<TopBar />);
    expect(html).toContain("Add item");
    expect(html).not.toContain("bg-accent");
  });

  it("makes Add item primary on Inventory only", () => {
    expect(topBarAddVariantForPath("/inventory")).toBe("primary");
    expect(topBarAddVariantForPath("/places")).toBe("secondary");
    expect(topBarAddVariantForPath("/settings/printer")).toBe("secondary");
    expect(topBarAddVariantForPath("/inventoryx")).toBe("secondary");
  });

  it("steps Add item back where the page has its own primary", () => {
    expect(topBarAddVariantForPath("/inventory/new")).toBe("secondary");
    expect(topBarAddVariantForPath("/i/7K2Q9X")).toBe("secondary");
    const search = (query: string) => new URLSearchParams(query);
    expect(topBarAddVariantForPath("/inventory", search("q=m3"))).toBe(
      "primary",
    );
  });

  it("on the run and its done page the top bar's Add item is secondary", () => {
    expect(topBarAddVariantForPath("/inventory/run")).toBe("secondary");
    expect(topBarAddVariantForPath("/inventory/run/done")).toBe("secondary");
    expect(
      topBarAddVariantForPath(
        "/inventory/run",
        new URLSearchParams("place=7K2Q9X"),
      ),
    ).toBe("secondary");
    // The list itself, with or without a category, is still the primary.
    expect(
      topBarAddVariantForPath(
        "/inventory",
        new URLSearchParams("category=nut"),
      ),
    ).toBe("primary");
  });

  it("keeps Add item primary with a row's detail panel open: the panel's Print label is secondary", () => {
    const search = (query: string) => new URLSearchParams(query);
    expect(topBarAddVariantForPath("/inventory", search("item=A4FAH5"))).toBe(
      "primary",
    );
  });
});

describe("topBarSearchForPath", () => {
  it("shows the Inventory search and keeps its filter", () => {
    const search = new URLSearchParams("q=m3&filter=low");
    expect(topBarSearchForPath("/inventory", search)).toEqual({
      query: "m3",
      filter: "low",
    });
    expect(topBarSearchForPath("/inventory", null)).toEqual({ query: "" });
    expect(topBarSearchForPath("/places", search)).toEqual({ query: "" });
  });

  it("keeps the Inventory size, and only a real one", () => {
    expect(
      topBarSearchForPath(
        "/inventory",
        new URLSearchParams("q=nut&size=m3&filter=low"),
      ),
    ).toEqual({ query: "nut", filter: "low", size: "M3" });
    expect(
      topBarSearchForPath("/inventory", new URLSearchParams("size=bogus")),
    ).toEqual({ query: "" });
    expect(
      topBarSearchForPath("/places", new URLSearchParams("size=M3")),
    ).toEqual({ query: "" });
  });

  it("the top bar's form carries the size as a hidden input", () => {
    const html = render(<TopBar query="nut" filter="low" size="M3" />);
    expect(html).toMatch(/<input type="hidden" name="size" value="M3"\/>/);
    expect(render(<TopBar query="nut" />)).not.toContain('name="size"');
  });

  it("keeps the Inventory category, and the top bar's form carries it", () => {
    expect(
      topBarSearchForPath(
        "/inventory",
        new URLSearchParams("q=nut&category=Machine%20screws&filter=low"),
      ),
    ).toEqual({
      query: "nut",
      filter: "low",
      category: "machine-screw",
    });
    expect(
      topBarSearchForPath("/inventory", new URLSearchParams("category=_none")),
    ).toEqual({ query: "", category: "_none" });
    expect(
      topBarSearchForPath("/inventory", new URLSearchParams("category=!!!")),
    ).toEqual({ query: "" });
    expect(
      topBarSearchForPath("/places", new URLSearchParams("category=nut")),
    ).toEqual({ query: "" });
    const html = render(
      <TopBar query="nut" category="machine-screw" filter="low" />,
    );
    expect(html).toMatch(
      /<input type="hidden" name="category" value="machine-screw"\/>/,
    );
    expect(render(<TopBar query="nut" />)).not.toContain('name="category"');
  });

  it("the top bar's search keeps the category", () => {
    // The live search builds its address with the category it was given.
    const html = render(<TopBar query="m3" category="_none" />);
    expect(html).toContain('value="_none"');
  });

  it("puts the query in the top bar's field", () => {
    const html = render(<TopBar query="m3" filter="low" />);
    expect(html).toContain('value="m3"');
    expect(html).toContain('name="filter"');
  });
});

describe("hideTabBarForPath", () => {
  it("hides the tab bar in the full-screen flows", () => {
    expect(
      hideTabBarForPath("/check/9b2f6c1e-0000-4000-8000-000000000000"),
    ).toBe(true);
    expect(
      hideTabBarForPath("/check/9b2f6c1e-0000-4000-8000-000000000000/review"),
    ).toBe(true);
    expect(hideTabBarForPath("/add/9b2f6c1e-0000-4000-8000-000000000000")).toBe(
      true,
    );
  });

  it("the run and its done page hide the tab bar", () => {
    for (const path of [
      "/inventory/run",
      "/inventory/run/",
      "/inventory/run/done",
    ]) {
      expect(hideTabBarForPath(path)).toBe(true);
    }
    // Only those two paths, not what merely starts like them.
    for (const path of ["/inventory/runs", "/inventory/run/other"]) {
      expect(hideTabBarForPath(path)).toBe(false);
    }
  });

  it("the grid page of a box hides the tab bar, and a box page does not", () => {
    for (const path of ["/places/BQQW6D/grid", "/places/BQQW6D/grid/"]) {
      expect(hideTabBarForPath(path)).toBe(true);
    }
    for (const path of [
      "/places/BQQW6D",
      "/places/BQQW6D/other",
      "/places/grid",
      "/places/BQQW6D/grid/more",
    ]) {
      expect(hideTabBarForPath(path)).toBe(false);
    }
  });

  it("Arrange bins of a drawer hides the tab bar too, and a drawer page does not", () => {
    for (const path of ["/places/BQQW6D/bins", "/places/BQQW6D/bins/"]) {
      expect(hideTabBarForPath(path)).toBe(true);
    }
    for (const path of [
      "/places/BQQW6D",
      "/places/bins",
      "/places/BQQW6D/bins/more",
    ]) {
      expect(hideTabBarForPath(path)).toBe(false);
    }
  });

  it("keeps it everywhere else", () => {
    for (const path of [
      "/check",
      "/check/start",
      "/add",
      "/inventory",
      "/places/BQQW6D",
      "/scan",
      "/more",
    ]) {
      expect(hideTabBarForPath(path)).toBe(false);
    }
  });
});

describe("SettingsNav", () => {
  it("lists the five sections and marks the active one", () => {
    const html = render(<SettingsNav active="api" />);
    expect(html).toContain("API &amp; MCP");
    expect(html.match(/<a /g)).toHaveLength(5);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });
});

describe("PhoneHeader", () => {
  it("top level: the mark and an h1", () => {
    const html = render(<PhoneHeader title="Inventory" />);
    expect(html).toContain("<h1");
    expect(html).toContain("type-h1");
    expect(html).toContain("<svg");
    expect(html).not.toContain('aria-label="Back"');
    expect(html).toContain("pt-[env(safe-area-inset-top)]");
  });

  it("pushed: a 44 px Back link, an ellipsised h3 and an action slot", () => {
    const html = render(
      <PhoneHeader
        title="Heat-set insert, brass"
        back={{ href: "/inventory", to: "Inventory" }}
        actions={<span>act</span>}
      />,
    );
    expect(html).toContain('aria-label="Back to Inventory"');
    expect(html).toContain('href="/inventory"');
    expect(html).toContain("size-11");
    expect(html).toContain("type-h3");
    expect(html).toContain("truncate");
    expect(html).toContain("act");
  });

  it("a Back that says where it goes is named for it, and still a real link", () => {
    const html = render(
      <PhoneHeader
        title="Heat-set insert, brass"
        back={{ href: "/inventory", to: "Inventory" }}
      />,
    );
    expect(html).toContain('aria-label="Back to Inventory"');
    expect(html).toContain('href="/inventory"');
    expect(html).toContain("data-back");
    expect(html).toContain("size-11");
  });

  it("an explicit label wins over the name built from `to`", () => {
    const html = render(
      <PhoneHeader
        title="x"
        back={{
          href: "/check/1",
          to: "Stock check",
          label: "Back to counting",
        }}
      />,
    );
    expect(html).toContain('aria-label="Back to counting"');
  });

  it("is hidden from 1024 px up unless told otherwise", () => {
    expect(render(<PhoneHeader title="x" />)).toContain("lg:hidden");
    expect(render(<PhoneHeader title="x" phoneOnly={false} />)).not.toContain(
      "lg:hidden",
    );
  });
});

describe("TabBar in landscape", () => {
  it("keeps its end items clear of the sensor housing", () => {
    const html = render(<TabBar active="inventory" />);
    expect(html).toContain("pl-[max(0.25rem,env(safe-area-inset-left))]");
    expect(html).toContain("pr-[max(0.25rem,env(safe-area-inset-right))]");
  });
});

describe("PageBody gutters", () => {
  it("are 16 px on a phone, 24 px from 768 px (tablet) and 32 px from 1440 px", () => {
    const html = render(<PageBody>x</PageBody>);
    expect(html).toContain("px-4");
    expect(html).toContain("md:px-6");
    expect(html).toContain("min-[90rem]:px-8");
  });
});

describe("PageHeader", () => {
  it("gives a desktop h1 beside the phone header", () => {
    const html = render(<PageHeader title="Places" />);
    expect(html.match(/<h1/g)).toHaveLength(2);
    expect(html).toContain("hidden items-center");
  });

  it("a pushed page with a named Back draws a second Back in the desktop block, above the title, with the words", () => {
    const html = render(
      <PageHeader
        title="Heat-set insert M3×5×4"
        back={{ href: "/inventory", to: "Inventory" }}
      />,
    );
    expect(html.match(/data-back/g)).toHaveLength(2);
    expect(html.match(/aria-label="Back to Inventory"/g)).toHaveLength(2);
    const desktop = html.slice(html.indexOf("hidden items-center"));
    expect(desktop).toContain("<span>Inventory</span>");
    expect(desktop.indexOf("data-back")).toBeLessThan(desktop.indexOf("<h1"));
    // The block's top padding is 16 px instead of 24 when it carries the row.
    expect(desktop).toContain("pt-4");
    expect(desktop).not.toContain("pt-6");
  });

  it("desktop: false leaves it out; a page without a Back has none", () => {
    const off = render(
      <PageHeader
        title="x"
        back={{ href: "/inventory", to: "Inventory", desktop: false }}
      />,
    );
    expect(off.match(/data-back/g)).toHaveLength(1);
    expect(off).toContain("pt-6");
    expect(render(<PageHeader title="x" />)).not.toContain("data-back");
  });
});

describe("ActionBar", () => {
  it("sits above the tab bar by default, with a wall top border", () => {
    const html = render(
      <ActionBar>
        <Button size="lg">Reorder</Button>
      </ActionBar>,
    );
    expect(html).toContain("fixed");
    expect(html).toContain("bottom-[calc(4rem+env(safe-area-inset-bottom))]");
    expect(html).toContain("border-wall border-t");
    expect(html).toContain("gap-2");
  });

  it("marks itself as a fixed bar, so the page and toasts clear it; an inline bar is not one", () => {
    const fixed = render(<ActionBar>x</ActionBar>);
    expect(fixed).toContain("data-action-bar");
    const flow = render(<ActionBar placement="flow">x</ActionBar>);
    expect(flow).toContain("data-action-bar");
    expect(render(<ActionBar placement="inline">x</ActionBar>)).not.toContain(
      "data-action-bar",
    );
  });

  it("keeps its buttons clear of the sensor housing in landscape", () => {
    const html = render(<ActionBar>x</ActionBar>);
    expect(html).toContain("pl-[max(1rem,env(safe-area-inset-left))]");
    expect(html).toContain("pr-[max(1rem,env(safe-area-inset-right))]");
  });

  it("lets its buttons shrink and wrap so no label is cut off at 320 px", () => {
    const html = render(
      <ActionBar>
        <Button size="lg">Keep counting</Button>
        <Button size="lg" variant="primary">
          Finish and update stock
        </Button>
      </ActionBar>,
    );
    const bar = html.replaceAll("&amp;", "&").replaceAll("&gt;", ">");
    // Never narrower than its own content, so no label is clipped (action-bar.test.tsx).
    expect(bar).toContain("[&>*]:min-w-min");
    expect(bar).toContain("[&>*]:flex-initial");
    expect(bar).toContain("[&>*]:whitespace-normal");
    // The last button, the primary, takes the room that is left.
    expect(bar).toContain("[&>:last-child]:flex-auto");
  });

  it("in flow it pads for the safe-area inset instead", () => {
    const html = render(
      <ActionBar placement="flow">
        <Button size="lg">Save</Button>
      </ActionBar>,
    );
    expect(html).toContain("pb-[calc(12px+env(safe-area-inset-bottom))]");
  });

  it("inline is not fixed", () => {
    expect(
      render(
        <ActionBar placement="inline">
          <Button size="lg">Save</Button>
        </ActionBar>,
      ),
    ).not.toContain("fixed");
  });
});

describe("DetailPanel", () => {
  it("is a 400 px labelled aside with a close link and children that keep their size", () => {
    const html = render(
      <DetailPanel
        title="Heat-set insert"
        eyebrow="Part · 7K2Q9X"
        closeHref="/inventory"
      >
        <p>body</p>
      </DetailPanel>,
    );
    expect(html).toMatch(/^<aside aria-labelledby="/);
    // A containing block of its own, so a child's absolutely positioned target
    // is clipped by the panel's scroll and never lengthens the page.
    expect(html).toMatch(/class="relative /);
    expect(html).toContain("w-[400px]");
    expect(html).toContain("border-l");
    expect(html).toContain("overflow-y-auto");
    expect(html).toContain("*:flex-none");
    expect(html).toContain('aria-label="Close details"');
    expect(html).toContain('href="/inventory"');
    expect(html).toContain("Heat-set insert");
  });

  it("renders a close button when given a handler", () => {
    const html = render(
      <DetailPanel title="x" onClose={() => {}}>
        <p>b</p>
      </DetailPanel>,
    );
    expect(html).toContain("<button");
  });
});

describe("DetailDock", () => {
  const html = render(
    <DetailDock>
      <DetailPanel title="Heat-set insert" closeHref="/inventory">
        body
      </DetailPanel>
    </DetailDock>,
  );

  it("overlays from the right edge on a scrim below 1440 px", () => {
    expect(html).toContain("absolute top-0 -bottom-6 right-0");
    expect(html).toContain("bg-scrim");
    expect(html).toContain("z-30");
    // Panel and scrim reach 1.5 rem below the shell: the bottom edge of the window.
    expect(html).toContain("absolute inset-x-0 top-0 -bottom-6 z-20 bg-scrim");
  });

  it("docks as a 400 px column and drops the scrim from 1440 px", () => {
    expect(html).toContain("min-[90rem]:relative");
    expect(html).toContain("min-[90rem]:w-[400px]");
    expect(html).toContain("min-[90rem]:hidden");
  });

  it("lays the docked panel over its column, so the panel's height never makes the page taller", () => {
    // The panel is out of flow (absolute, all four edges) in the column that
    // the shell's row stretches; its own overflow-y-auto then scrolls it.
    expect(html).toContain("min-[90rem]:*:absolute");
    expect(html).toContain("min-[90rem]:*:inset-0");
    expect(html).toContain("overflow-y-auto");
    expect(html).not.toContain("min-[90rem]:static");
  });

  it("keeps the panel's own markup: a labelled aside with a close link", () => {
    expect(html).toContain("<aside");
    expect(html).toContain('aria-label="Close details"');
    expect(html).toContain('href="/inventory"');
  });
});
