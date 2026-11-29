import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DeviceListView, deviceWords } from "./device-list";

const rows = [
  {
    id: "a",
    name: "Safari on iPhone",
    current: true,
    lastUsed: "Today 14:02",
    lastUsedIso: "2026-11-29T14:02:00.000Z",
  },
  {
    id: "b",
    name: "Chrome on Mac",
    current: false,
    lastUsed: "Today 09:10",
    lastUsedIso: "2026-11-29T09:10:00.000Z",
  },
];

describe("deviceWords", () => {
  it("says devices while sign-in is needed and browsers while it is off", () => {
    expect(deviceWords(false).signOutAll).toBe("Sign out all other devices");
    expect(deviceWords(true).signOutAll).toBe("Sign out all other browsers");
    expect(deviceWords(false).others(5)).toBe("Signed out 5 other devices.");
    expect(deviceWords(true).others(5)).toBe("Signed out 5 other browsers.");
    expect(deviceWords(true).others(1)).toBe("Signed out 1 other browser.");
    expect(deviceWords(true).one).toBe("Signed out that browser.");
    expect(deviceWords(false).one).toBe("Signed out that device.");
    expect(deviceWords(true).none).toBe("No other browsers have Bindex open.");
  });
});

describe("DeviceListView", () => {
  it("keeps the device words by default and uses the browser words while off", () => {
    expect(renderToStaticMarkup(<DeviceListView devices={rows} />)).toContain(
      "Sign out all other devices",
    );
    const off = renderToStaticMarkup(
      <DeviceListView devices={rows} browsers />,
    );
    expect(off).toContain("Sign out all other browsers");
    expect(off).not.toContain("other devices");
  });
});
