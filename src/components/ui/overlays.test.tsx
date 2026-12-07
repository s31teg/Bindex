import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DoneNote } from "@/components/scan/done-note";
import { BottomSheet } from "./bottom-sheet";
import { cx } from "./cx";
import { Dialog } from "./dialog";
import {
  ACTION_BAR_HEIGHT,
  OK_BAR,
  ON_OK_BUTTON,
  type ToastApi,
  ToastProvider,
  ToastView,
  useToast,
} from "./toast";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Dialog", () => {
  const html = render(
    <Dialog
      open={false}
      onClose={() => {}}
      title="Delete Heat-set insert?"
      description="Removes the part and its history."
      footer={<button type="button">Cancel</button>}
    >
      <p>body</p>
    </Dialog>,
  );

  it("is a native dialog labelled by its title and described by its text", () => {
    expect(html).toMatch(/^<dialog/);
    const labelledBy = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(html).toContain(`id="${labelledBy}"`);
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toMatch(
      /<h2[^>]*tabindex="-1"[^>]*>Delete Heat-set insert\?<\/h2>/,
    );
  });

  it("is marked data-modal=dialog, and its footer data-modal-footer", () => {
    expect(html).toContain('data-modal="dialog"');
    expect(html).toContain('data-modal-footer=""');
  });

  it("is hidden until opened (the native dialog stays display:none)", () => {
    expect(html).not.toMatch(/<dialog[^>]*\sopen[\s=>]/);
    expect(html).toContain("open:flex");
    expect(html).toContain("backdrop:bg-scrim");
  });

  it("is a centred, 440 px max panel with a radius-10 wall border", () => {
    expect(html).toContain("max-w-110");
    expect(html).toContain("rounded-lg");
    expect(html).toContain("border-wall");
    expect(html).toContain("Cancel");
  });
});

describe("BottomSheet", () => {
  const html = render(
    <BottomSheet open={false} onClose={() => {}} title="Found it">
      <p>body</p>
    </BottomSheet>,
  );

  it("is a native dialog attached to the bottom, rounded on top, with a grabber", () => {
    expect(html).toMatch(/^<dialog/);
    expect(html).toContain("mt-auto");
    expect(html).toContain("rounded-t-lg");
    expect(html).toContain("h-1 w-9");
    expect(html).toContain("open:animate-sheet-in");
  });

  it("is marked data-modal=sheet, and a footer only when it has one", () => {
    expect(html).toContain('data-modal="sheet"');
    expect(html).not.toContain("data-modal-footer");
    const withFooter = render(
      <BottomSheet
        open={false}
        onClose={() => {}}
        title="Found it"
        footer={<button type="button">Cancel</button>}
      />,
    );
    expect(withFooter).toContain('data-modal-footer=""');
  });

  it("keeps its footer in view only when asked: sticky to the bottom edge, with room under what is scrolled to", () => {
    const footer = <button type="button">Cancel</button>;
    const plain = render(
      <BottomSheet
        open={false}
        onClose={() => {}}
        title="Found it"
        footer={footer}
      />,
    );
    expect(plain).not.toContain("sticky");
    expect(plain).not.toContain("scroll-pb-28");
    const sticky = render(
      <BottomSheet
        open={false}
        onClose={() => {}}
        title="Found it"
        footer={footer}
        stickyFooter
      />,
    );
    expect(sticky).toMatch(
      /data-modal-footer="" class="[^"]*\bsticky bottom-0\b/,
    );
    expect(sticky).toContain("scroll-pb-28");
  });

  it("T2: a sticky footer paints the sheet's surface colour into the gutter on each side, from the theme's token, and a plain footer does not", () => {
    const footer = <button type="button">Cancel</button>;
    const footerClass = (
      variant: "sheet" | "dialog",
      stickyFooter: boolean,
    ) => {
      const Shell = variant === "sheet" ? BottomSheet : Dialog;
      return (
        /data-modal-footer="" class="([^"]*)"/.exec(
          render(
            <Shell
              open={false}
              onClose={() => {}}
              title="Found it"
              footer={footer}
              stickyFooter={stickyFooter}
            />,
          ),
        )?.[1] ?? ""
      );
    };
    const surface = "var(--color-surface)";
    // A phone's sheet is square at the bottom: one flat shadow a side, 1.5rem wide, no blur and no spread.
    const phone = `[box-shadow:calc(-1*max(1.5rem,env(safe-area-inset-left)))_0_0_0_${surface},max(1.5rem,env(safe-area-inset-right))_0_0_0_${surface}]`;
    // A rounded dialog leaves its 10 px bottom corner alone, so its anti-aliased border arc is not painted over.
    const round = `[box-shadow:-14px_0_0_0_${surface},-29px_-5px_0_-5px_${surface},14px_0_0_0_${surface},29px_-5px_0_-5px_${surface}]`;
    const sheet = footerClass("sheet", true);
    expect(sheet).toContain(phone);
    expect(sheet).toContain(`md:${round}`);
    expect(footerClass("dialog", true)).toContain(round);
    expect(footerClass("dialog", true)).not.toContain(phone);
    // The colour is the token, never a literal.
    for (const html of [sheet, footerClass("dialog", true)]) {
      expect(html).not.toMatch(/#[0-9a-f]{3,8}|rgb\(/i);
      // The footer's own box is as it was: the same position, padding, rule and margins.
      expect(html).toContain("sticky bottom-0 z-10");
      expect(html).toContain("border-line border-t bg-surface pt-3");
    }
    for (const variant of ["sheet", "dialog"] as const) {
      const plain = footerClass(variant, false);
      expect(plain).not.toContain("box-shadow");
      expect(plain).not.toContain("sticky");
    }
  });

  it("has a Close button of 44 px and pads for the safe area", () => {
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain("size-11");
    expect(html).toContain("env(safe-area-inset-bottom)");
  });
});

describe("a dialog with a detail paragraph", () => {
  const html = render(
    <BottomSheet
      open={false}
      onClose={() => {}}
      title="Remove 5 compartments?"
      description="First."
      detail="Second."
    >
      <p>body</p>
    </BottomSheet>,
  );

  it("is described by the description and the detail, both announced", () => {
    const ids = html.match(/aria-describedby="([^"]+)"/)?.[1]?.split(" ");
    expect(ids).toHaveLength(2);
    expect(html).toMatch(new RegExp(`id="${ids?.[0]}"[^>]*>First\\.</p>`));
    expect(html).toMatch(new RegExp(`id="${ids?.[1]}"[^>]*>Second\\.</p>`));
  });

  it("leaves the description as the only id when there is no detail", () => {
    const plain = render(
      <BottomSheet open={false} onClose={() => {}} title="T" description="D" />,
    );
    expect(plain.match(/aria-describedby="([^"]+)"/)?.[1]).not.toContain(" ");
  });
});

describe("Toast", () => {
  it("ToastView success shows the message and an Undo action", () => {
    const html = render(
      <ToastView
        message="Removed 5. 41 left."
        action={{ label: "Undo", onAction: () => {} }}
      />,
    );
    expect(html).toContain("Removed 5. 41 left.");
    expect(html).toMatch(/<button[^>]*>Undo<\/button>/);
    expect(html).toContain("bg-inverse");
    expect(html).toContain("text-accent-on-inverse");
  });

  it("an error toast is inverse too (never red) and can be dismissed", () => {
    const html = render(
      <ToastView
        kind="error"
        message="Printer offline. Not printed."
        action={{ label: "Retry", onAction: () => {} }}
        onDismiss={() => {}}
      />,
    );
    expect(html).toContain("Printer offline. Not printed.");
    expect(html).toContain("bg-inverse");
    expect(html).not.toContain("danger");
    expect(html).toContain('aria-label="Dismiss"');
  });

  it("the provider keeps polite and assertive live regions mounted", () => {
    const html = render(
      <ToastProvider>
        <p>app</p>
      </ToastProvider>,
    );
    expect(html).toContain("<p>app</p>");
    expect(html).toMatch(/<output[^>]*aria-live="polite"/);
    expect(html).toContain('role="alert"');
  });

  it("the provider takes its offset above the tab bar from bottomOffset, and a separate one from 1024 px", () => {
    const html = render(
      <ToastProvider
        bottomOffset="calc(4rem + 1px + env(safe-area-inset-bottom))"
        bottomOffsetLg="0px"
      >
        <p>app</p>
      </ToastProvider>,
    );
    expect(html).toContain(
      "--toast-bottom:calc(4rem + 1px + env(safe-area-inset-bottom))",
    );
    expect(html).toContain("--toast-bottom-lg:0px");
    expect(html).toContain(
      "pb-[calc(var(--toast-bottom)+var(--toast-extra)+8px)]",
    );
    expect(html).toContain("lg:pb-[calc(var(--toast-bottom-lg)+8px)]");
  });

  it("the desktop offset follows the phone one when not given", () => {
    const html = render(
      <ToastProvider bottomOffset="12px">
        <p>app</p>
      </ToastProvider>,
    );
    expect(html).toContain("--toast-bottom:12px");
    expect(html).toContain("--toast-bottom-lg:12px");
  });

  it("clears a fixed ActionBar by the height it publishes, and nothing when there is none", () => {
    const html = render(
      <ToastProvider>
        <p>app</p>
      </ToastProvider>,
    );
    expect(html).toContain("--toast-extra:var(--action-bar-offset, 0px)");
    expect(ACTION_BAR_HEIGHT).toBe("77px");
  });

  it("useToast outside a provider fails loudly", () => {
    function Bad() {
      useToast();
      return null;
    }
    expect(() => render(<Bad />)).toThrow(/ToastProvider/);
  });
});

describe("the green pop-up (the toast's done kind)", () => {
  const html = render(
    <ToastView
      kind="done"
      message="Removed 3 Heat-set insert M3×5×4. 129 left."
      action={{ label: "Undo", onAction: () => {} }}
    />,
  );

  it("is the green bar of a sent notice with a Check and the sentence in bodyStrong, never ink", () => {
    expect(html).toContain(`class="${cx(OK_BAR, "box-border w-full")}"`);
    expect(html).toContain("bg-ok-fill");
    expect(html).toContain("text-on-ok-fill");
    expect(html).not.toContain("bg-inverse");
    expect(html.match(/lucide-check/g)).toHaveLength(1);
    expect(html).toMatch(
      /<span class="type-body-strong[^"]*">Removed 3 Heat-set insert M3×5×4\. 129 left\.<\/span>/,
    );
    expect(html).not.toContain('aria-label="Dismiss"');
  });

  it("has an Undo that is 44 px, with the Undo icon, in the classes of the green note's line Undo", () => {
    const button = html.match(/<button[^>]*>/)?.[0] ?? "";
    expect(button).toContain(`class="${cx(ON_OK_BUTTON, "h-11 gap-2")}"`);
    expect(html).toContain("lucide-undo-2");
    expect(html).toMatch(/<\/svg>Undo<\/button>/);
    // The same classes as DoneNote's Undo on a line, so nothing is drawn twice.
    const note = render(
      <DoneNote text="Added 1." undo={() => {}} place="line" />,
    );
    expect(note.match(/<button[^>]*>/)?.[0]).toBe(button);
  });

  it("draws no button when there is no action, and a toast of another kind is as before", () => {
    const plain = render(
      <ToastView kind="done" message="Put back 3. 132 left." />,
    );
    expect(plain).not.toContain("<button");
    expect(plain).toContain("bg-ok-fill");
    const ink = render(<ToastView kind="success" message="Saved." />);
    expect(ink).toContain("bg-inverse");
    expect(ink).not.toContain("bg-ok-fill");
  });

  it("the provider reads the id of the toast showing, and null when none shows", () => {
    let api: ToastApi | null = null;
    function Grab() {
      api = useToast();
      return null;
    }
    render(
      <ToastProvider>
        <Grab />
      </ToastProvider>,
    );
    const toast = api as ToastApi | null;
    if (!toast) throw new Error("no toast api");
    expect(toast.currentId()).toBeNull();
    const id = toast.show({ message: "Removed 3. 129 left.", kind: "done" });
    expect(toast.currentId()).toBe(id);
    const next = toast.show({ message: "Another." });
    expect(next).toBeGreaterThan(id);
    expect(toast.currentId()).toBe(next);
    toast.dismiss();
    expect(toast.currentId()).toBeNull();
  });
});
