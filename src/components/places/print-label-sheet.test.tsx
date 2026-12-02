import { Printer } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { PrintLabelSheet } from "./print-label-sheet";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/BQQW6D",
}));

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<ToastProvider>{node}</ToastProvider>);
/** The sheet's own trigger: the first button, before the dialog. */
const trigger = (html: string) =>
  /<button[^>]*aria-haspopup="dialog"[^>]*>[\s\S]*?<\/button>/.exec(
    html,
  )?.[0] ?? "";

describe("the label sheet's button", () => {
  it("without a name is as before: the printer icon and its words", () => {
    const button = trigger(
      render(
        <PrintLabelSheet label="Print label" title="Place label">
          <div />
        </PrintLabelSheet>,
      ),
    );
    expect(button).toContain("lucide-printer");
    expect(button).toContain("Print label");
    expect(button).not.toContain("aria-label");
  });

  it("with a name is named by it, and draws no icon of its own: the row's label brings it", () => {
    const button = trigger(
      render(
        <PrintLabelSheet
          label={
            <>
              <Printer />
              <span>Print</span>
            </>
          }
          name="Print place label"
          title="Place label"
          className="w-full"
        >
          <div />
        </PrintLabelSheet>,
      ),
    );
    expect(button).toContain('aria-label="Print place label"');
    expect(button.match(/<svg/g)).toHaveLength(1);
    expect(button).toContain("<span>Print</span>");
    expect(button).toContain("w-full");
  });

  it("keeps the sheet's title in the first HTML and its body out of it", () => {
    const html = render(
      <PrintLabelSheet
        label="Print"
        name="Print place label"
        title="Place label"
      >
        <p>the label block</p>
      </PrintLabelSheet>,
    );
    expect(html).toContain("Place label");
    expect(html).not.toContain("the label block");
  });
});
