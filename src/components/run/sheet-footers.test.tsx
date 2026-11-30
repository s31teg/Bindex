import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { footerSizes } from "@/components/ui/test-utils";
import { startPlacing } from "@/lib/item-run";
import { initialRunState } from "./run-model";
import { RunWhere } from "./run-where";
import { RunWhich } from "./run-which";

vi.mock("@/app/(app)/places/actions", () => ({
  loadBoxMap: async () => ({ ok: false }),
}));

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

// A sheet's buttons are 52 px, Cancel included (amendment 40).
describe("the add-a-run sheets' footers", () => {
  it("Step 3 has two sheets (a compartment that holds something, and another box), each with two 52 px buttons", () => {
    const html = render(
      <RunWhere
        lines={[]}
        places={[]}
        place={null}
        placing={startPlacing([])}
        dispatch={() => {}}
        onBack={() => {}}
        onCheck={() => {}}
      />,
    );
    expect(html).toContain(">Put it there too</button>");
    expect(html).toContain(">Keep this box</button>");
    expect(footerSizes(html)).toEqual(["lg", "lg", "lg", "lg"]);
  });

  it("Step 2 has one sheet, 'Change to ...?', with two 52 px buttons", () => {
    const html = render(
      <RunWhich
        kind="machine-screw"
        controls={[]}
        gridView={{ status: "loading" }}
        state={initialRunState("machine-screw")}
        dispatch={() => {}}
        onRetry={() => {}}
        onBack={() => {}}
        onNext={() => {}}
        onCheck={() => {}}
      />,
    );
    expect(html).toContain(">Change</button>");
    expect(footerSizes(html)).toEqual(["lg", "lg"]);
  });
});
