import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  formatMovementWhen,
  MovementList,
  MovementRow,
  movementAmount,
  movementTitle,
  signedAmount,
} from "./movement-row";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("signedAmount", () => {
  it("uses a true minus sign and an explicit plus", () => {
    expect(signedAmount(-4)).toBe("−4");
    expect(signedAmount(20)).toBe("+20");
  });
});

describe("movementTitle", () => {
  it("names the reason in words", () => {
    expect(movementTitle("consume")).toBe("Used");
    expect(movementTitle("receive")).toBe("Received");
    expect(movementTitle("count")).toBe("Counted");
  });
});

describe("movementAmount", () => {
  it("puts the counted quantity, unsigned, in the amount column of a count", () => {
    expect(movementAmount("count", undefined, 116)).toBe("116");
    expect(movementAmount("count", -4, 116)).toBe("116");
    expect(movementAmount("count", undefined, 0)).toBe("0");
  });

  it("shows the signed change for every other reason", () => {
    expect(movementAmount("consume", -4)).toBe("−4");
    expect(movementAmount("receive", 20)).toBe("+20");
    expect(movementAmount("count", 3)).toBe("+3");
  });

  it("shows nothing when there is neither", () => {
    expect(movementAmount("count")).toBeNull();
  });
});

describe("formatMovementWhen", () => {
  const now = new Date(2026, 10, 27, 15, 0);
  it("shows the time today, the weekday this week and the date later", () => {
    expect(formatMovementWhen(new Date(2026, 10, 27, 14, 2), now)).toBe(
      "Today 14:02",
    );
    expect(formatMovementWhen(new Date(2026, 10, 25, 18, 40), now)).toBe(
      "Wed 18:40",
    );
    expect(formatMovementWhen(new Date(2026, 10, 12, 9, 0), now)).toBe(
      "12 Nov",
    );
    expect(formatMovementWhen(new Date(2026, 10, 2, 9, 0), now)).toBe("2 Nov");
  });

  it("writes all twelve months from the one table, September as Sep", () => {
    const names = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const later = new Date(2027, 11, 31, 12, 0);
    names.forEach((name, month) => {
      expect(formatMovementWhen(new Date(2026, month, 9, 9, 0), later)).toBe(
        `9 ${name}`,
      );
    });
  });
});

describe("MovementRow", () => {
  it("shows the signed amount, the reason in words and the time", () => {
    const html = render(
      <MovementRow
        delta={-4}
        reason="consume"
        when="Today 14:02"
        dateTime="2026-11-27T14:02"
      />,
    );
    expect(html).toContain("−4");
    expect(html).toContain("Used");
    expect(html).toContain('<time dateTime="2026-11-27T14:02"');
    expect(html).toContain("Today 14:02");
    expect(html).toContain("Removed 4.");
    expect(html).not.toContain("<a ");
  });

  it("never colours the amount", () => {
    const html = render(
      <MovementRow delta={20} reason="receive" when="12 Nov" />,
    );
    expect(html).toContain("+20");
    expect(html).not.toMatch(/text-(danger|ok|accent|warn)/);
  });

  it("a count shows the counted quantity in the amount column and 'Counted' as the title", () => {
    const html = render(
      <MovementRow reason="count" counted={116} when="2 Nov" />,
    );
    expect(html).toMatch(/type-qty-sm[^>]*>116<\/span>/);
    expect(html).toContain(">Counted</span>");
    expect(html).not.toContain("Counted 116");
    expect(html).not.toContain("–");
    expect(html).not.toContain("Removed");
    expect(html).not.toContain("Added");
  });

  it("is a 48 px row", () => {
    expect(
      render(<MovementRow delta={1} reason="adjust" when="x" />),
    ).toContain("min-h-12");
  });
});

describe("MovementList", () => {
  it("is a label card titled Recent movements with hairlines between rows", () => {
    const html = render(
      <MovementList showAllHref="/inventory/7K2Q9X/movements">
        <MovementRow delta={-4} reason="consume" when="Today 14:02" />
      </MovementList>,
    );
    expect(html).toContain("Recent movements");
    expect(html).toContain("divide-line");
    expect(html).toContain("Show all");
  });

  it("Show all says what it shows to a screen reader: 'Show all movements'", () => {
    const html = render(
      <MovementList showAllHref="/i/7K2Q9X/movements">
        <MovementRow delta={-4} reason="consume" when="Today 14:02" />
      </MovementList>,
    );
    expect(html).toContain('Show all<span class="sr-only"> movements</span>');
  });

  it("leaves out Show all when there is nowhere to go", () => {
    expect(
      render(
        <MovementList>
          <MovementRow delta={1} reason="adjust" when="x" />
        </MovementList>,
      ),
    ).not.toContain("Show all");
  });
});
