/**
 * A person-sized name for a browser from its User-Agent string: "Safari on
 * iPhone", "Chrome on Windows". The string is whatever the browser sent, so
 * this only recognises the common cases and otherwise says "Unknown device".
 */
export function describeDevice(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  if (ua === "") return "Unknown device";

  const browser = /\bEdg(?:e|A|iOS)?\//.test(ua)
    ? "Edge"
    : /\b(?:OPR|Opera)\//.test(ua)
      ? "Opera"
      : /(?:Firefox|FxiOS)\//.test(ua)
        ? "Firefox"
        : /(?:Chrome|CriOS)\//.test(ua)
          ? "Chrome"
          : /\bSafari\//.test(ua)
            ? "Safari"
            : null;

  const system = /\biPhone\b/.test(ua)
    ? "iPhone"
    : /\biPad\b/.test(ua)
      ? "iPad"
      : /\bAndroid\b/.test(ua)
        ? "Android"
        : /\bCrOS\b/.test(ua)
          ? "ChromeOS"
          : /\bMacintosh\b|\bMac OS X\b/.test(ua)
            ? "Mac"
            : /\bWindows\b/.test(ua)
              ? "Windows"
              : /\bLinux\b/.test(ua)
                ? "Linux"
                : null;

  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown device";
}

/** Devices in the order the list shows them: this device first, then the others, most recently used first. */
export function sortDevices<
  T extends { current: boolean; lastUsedIso: string },
>(devices: readonly T[]): T[] {
  return [...devices].sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return Date.parse(b.lastUsedIso) - Date.parse(a.lastUsedIso);
  });
}
