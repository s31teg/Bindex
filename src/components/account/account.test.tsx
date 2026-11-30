import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChangePasswordForm } from "./change-password-form";
import { ConnectCard, connectCommand } from "./connect-card";
import { describeDevice, sortDevices } from "./device";
import { DeviceListView } from "./device-list";
import { FormMessage } from "./form-message";
import { errorState, waitPhrase } from "./form-state";
import { LoginForm } from "./login-form";
import { OnceNotice } from "./new-token-dialog";
import { SetupForm } from "./setup-form";
import { TokenCards, type TokenRow, TokenTable } from "./token-list";
import { ToolsCard } from "./tools-card";

const token: TokenRow = {
  id: "t1",
  name: "Claude Code",
  scopes: ["read", "write"],
  prefix: "1a2b3c4d",
  created: "12 Nov",
  lastUsed: "Today 14:02",
  expires: "Never",
  expired: false,
};

describe("waitPhrase", () => {
  it("says seconds, minutes and hours", () => {
    expect(waitPhrase(1)).toBe("1 second");
    expect(waitPhrase(12)).toBe("12 seconds");
    expect(waitPhrase(61)).toBe("2 minutes");
    expect(waitPhrase(60)).toBe("1 minute");
    expect(waitPhrase(3601)).toBe("2 hours");
  });
});

describe("errorState", () => {
  const failure = (error: object) =>
    ({ ok: false, error }) as Parameters<typeof errorState>[0];

  it("says how long to wait on a rate limit", () => {
    const state = errorState(
      failure({
        code: "rate_limited",
        message: "x",
        details: { retryAfterSeconds: 90 },
      }),
      { username: "a" },
    );
    expect(state.message).toBe("Too many attempts. Try again in 2 minutes.");
    expect(state.values).toEqual({ username: "a" });
  });

  it("uses one neutral line for a failed sign-in", () => {
    const state = errorState(
      failure({
        code: "unauthorised",
        message: "Invalid username or password",
      }),
      {},
      { unauthorised: "Wrong username or password." },
    );
    expect(state.message).toBe("Wrong username or password.");
  });

  it("keeps field messages beside their fields", () => {
    const state = errorState(
      failure({
        code: "validation_error",
        message: "Invalid input",
        fields: { code: "Wrong or expired setup code" },
      }),
      {},
    );
    expect(state.fields.code).toBe("Wrong or expired setup code");
    expect(state.message).toBeUndefined();
  });
});

describe("describeDevice", () => {
  it("names common browsers and systems", () => {
    expect(
      describeDevice(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari on iPhone");
    expect(
      describeDevice(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0",
      ),
    ).toBe("Edge on Windows");
    expect(
      describeDevice(
        "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0",
      ),
    ).toBe("Firefox on Linux");
    expect(describeDevice(null)).toBe("Unknown device");
    expect(describeDevice("curl/8.0")).toBe("Unknown device");
  });
});

describe("FormMessage", () => {
  it("is an alert for errors and a status for confirmations", () => {
    expect(
      renderToStaticMarkup(<FormMessage kind="error">Bad</FormMessage>),
    ).toContain('role="alert"');
    expect(
      renderToStaticMarkup(<FormMessage kind="success">Saved.</FormMessage>),
    ).toContain('role="status"');
  });
});

describe("DeviceListView", () => {
  const devices = [
    {
      id: "a",
      name: "Safari on iPhone",
      current: true,
      lastUsed: "Today 14:02",
      lastUsedIso: "2030-01-01T14:02:00Z",
    },
    {
      id: "b",
      name: "Chrome on Windows",
      current: false,
      lastUsed: "12 Nov",
      lastUsedIso: "2030-01-01T14:02:00Z",
    },
  ];

  it("marks this device in words and offers Sign out only for the others", () => {
    const html = renderToStaticMarkup(<DeviceListView devices={devices} />);
    expect(html).toContain("This device");
    expect(html.match(/>Sign out</g)).toHaveLength(1);
    expect(html).toContain("Sign out all other devices");
    expect(html).toContain("Last used");
  });

  it("lists this device first, then the others by last use", () => {
    const list = [
      {
        id: "old",
        name: "Chrome on Mac",
        current: false,
        lastUsed: "2 Nov",
        lastUsedIso: "2030-01-01T09:00:00Z",
      },
      {
        id: "here",
        name: "Safari on iPhone",
        current: true,
        lastUsed: "Today",
        lastUsedIso: "2030-01-05T09:00:00Z",
      },
      {
        id: "recent",
        name: "Firefox on Windows",
        current: false,
        lastUsed: "Yesterday",
        lastUsedIso: "2030-01-04T09:00:00Z",
      },
    ];
    expect(sortDevices(list).map((d) => d.id)).toEqual([
      "here",
      "recent",
      "old",
    ]);
    const html = renderToStaticMarkup(<DeviceListView devices={list} />);
    expect(html.indexOf("Safari on iPhone")).toBeLessThan(
      html.indexOf("Firefox on Windows"),
    );
    expect(html.indexOf("Firefox on Windows")).toBeLessThan(
      html.indexOf("Chrome on Mac"),
    );
  });

  it("says so when there are no other devices", () => {
    const html = renderToStaticMarkup(
      <DeviceListView devices={devices.slice(0, 1)} />,
    );
    expect(html).toContain("No other devices are signed in.");
    expect(html).not.toContain("Sign out all other devices");
  });
});

describe("token list", () => {
  it("shows the prefix, scopes and a Revoke button, never a secret", () => {
    const table = renderToStaticMarkup(<TokenTable tokens={[token]} />);
    const cards = renderToStaticMarkup(<TokenCards tokens={[token]} />);
    for (const html of [table, cards]) {
      expect(html).toContain("bdx_1a2b3c4d…");
      expect(html).toContain("read, write");
      expect(html).toContain('aria-label="Revoke Claude Code"');
    }
    for (const heading of [
      "Name",
      "Scopes",
      "Prefix",
      "Created",
      "Last used",
      "Expires",
    ]) {
      expect(table).toContain(`>${heading}</th>`);
    }
  });

  it("says when a token has expired", () => {
    const html = renderToStaticMarkup(
      <TokenCards tokens={[{ ...token, expires: "3 Nov", expired: true }]} />,
    );
    expect(html).toContain("Expired 3 Nov");
  });
});

describe("connectCommand", () => {
  it("uses the address and the <token> placeholder", () => {
    expect(connectCommand("https://bindex.example.com")).toBe(
      'claude mcp add --transport http bindex https://bindex.example.com/mcp --header "Authorization: Bearer <token>"',
    );
  });
});

describe("ConnectCard", () => {
  it("shows the whole command wrapped, not in a one-line box that scrolls", () => {
    const html = renderToStaticMarkup(
      <ConnectCard baseUrl="https://bindex.example.com" />,
    );
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).not.toContain("overflow-auto");
    expect(html).toContain("Copy</button>");
    expect(html).toContain("Authorization: Bearer &lt;token&gt;");
  });
});

describe("ToolsCard", () => {
  it("tags every tool read or write in words", () => {
    const html = renderToStaticMarkup(
      <ToolsCard
        tools={[
          { name: "low_stock", access: "read", description: "Low." },
          { name: "adjust_stock", access: "write", description: "Adjust." },
          { name: "print_label", access: "print", description: "Print." },
        ]}
      />,
    );
    expect(html).toContain("low_stock");
    expect(html).toContain(">Read<");
    expect(html).toContain(">Write<");
    expect(html).toContain(">Print<");
  });
});

describe("OnceNotice", () => {
  it("warns that the token will not be shown again", () => {
    expect(renderToStaticMarkup(<OnceNotice />)).toContain(
      "will not be shown again",
    );
  });
});

describe("forms validate on the server", () => {
  const off = /<form[^>]*\snovalidate/i;
  it("turns the browser's own validation bubble off in every form", () => {
    expect(renderToStaticMarkup(<SetupForm passwordMin={10} />)).toMatch(off);
    expect(renderToStaticMarkup(<LoginForm next="/" />)).toMatch(off);
    expect(
      renderToStaticMarkup(<ChangePasswordForm passwordMin={10} />),
    ).toMatch(off);
  });
});

describe("the way forward of a screen with no action bar", () => {
  // Amendment 40: 52 px. The end-to-end guard (flow 91) cannot reach /setup
  // once an account exists, so the first-run button is held here.
  const submit = (html: string) =>
    /<button\b[^>]*\stype="submit"[^>]*>[\s\S]*?<\/button>/.exec(html)?.[0] ??
    "";
  it("is a 52 px button on first-run setup and on sign-in", () => {
    const setup = submit(renderToStaticMarkup(<SetupForm passwordMin={10} />));
    expect(setup).toContain("Create account");
    expect(setup).toMatch(/^<button\b[^>]*\sdata-size="lg"/);
    const signIn = submit(renderToStaticMarkup(<LoginForm next="/" />));
    expect(signIn).toContain("Sign in");
    expect(signIn).toMatch(/^<button\b[^>]*\sdata-size="lg"/);
  });
});
