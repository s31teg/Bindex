import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignInCardView, type SignInCardViewProps } from "./sign-in-card";
import {
  AddAddressDialog,
  TurnOffDialog,
  TurnOnDialog,
} from "./sign-in-dialogs";
import {
  type AddressChoice,
  addressHint,
  candidateHint,
  formatSince,
  LOCAL_ADDRESS_ADD_WARNING,
  LOCAL_ADDRESS_WARNING,
  type SignInCardProps,
} from "./sign-in-view";

const TEAM = "example-team.cloudflareaccess.com";
const SINCE = "2026-11-29T10:00:00.000Z";

const base: SignInCardProps = {
  state: "needed",
  addresses: [],
  labelHost: "bindex.example.com",
  thisPage: ["bindex.example.com"],
  thisPageView: null,
  offer: { offer: "network" },
  candidates: [],
};

const card = (props: Partial<SignInCardViewProps>) =>
  renderToStaticMarkup(<SignInCardView {...base} {...props} />);

/** The text of the markup: tags dropped, entities decoded, runs of space folded. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((match) =>
    text(match[1] ?? ""),
  );

describe("Sign-in card, sign-in needed (5.1)", () => {
  it("says Sign-in needed with its words, and offers the switch on a home network", () => {
    const html = card({});
    const words = text(html);
    expect(words).toContain("Sign-in");
    expect(words).toContain("Sign-in needed");
    expect(words).toContain(
      "Every browser and phone signs in with your password.",
    );
    expect(words).toContain(
      "You can turn it off behind Cloudflare Access, where Bindex checks Access's sign-in itself, or on a home network where you trust every device. A sign-in page in front of Bindex keeps asking on its own schedule.",
    );
    expect(buttons(html)).toEqual(["Turn off sign-in"]);
    // A secondary button: Index Blue is for the screen's one primary action.
    expect(html).toContain("border-wall bg-surface");
    expect(html).not.toContain("bg-accent");
  });

  it("behind Access names the team and offers the switch", () => {
    const html = card({ offer: { offer: "access", teamDomain: TEAM } });
    expect(text(html)).toContain(
      `Cloudflare Access is set up for this Bindex (${TEAM}).`,
    );
    expect(buttons(html)).toEqual(["Turn off sign-in"]);
  });

  it("through Cloudflare without the Access settings says what to set, with no button", () => {
    const html = card({
      offer: { offer: "none", why: "through-cloudflare" },
    });
    expect(text(html)).toContain(
      "This page came through Cloudflare. To turn sign-in off behind Cloudflare Access, set BINDEX_ACCESS_TEAM_DOMAIN and BINDEX_ACCESS_AUD for Bindex and restart it (see Sign-in off in docs/deployment.md). For a home network, turn it off from a device at home instead.",
    );
    expect(buttons(html)).toEqual([]);
  });

  it("with Access set up but no Access token on this page says to open it through Access, with no button", () => {
    const html = card({
      offer: { offer: "none", why: "access-needs-tunnel" },
    });
    expect(text(html)).toContain(
      "Cloudflare Access is set up for this Bindex, so sign-in can only be turned off from a page that came through Access. Open Bindex at its Cloudflare address.",
    );
    expect(buttons(html)).toEqual([]);
  });

  it("an invalid Access setting shows no extra words and no button", () => {
    const html = card({ offer: { offer: "none", why: "access-invalid" } });
    expect(text(html)).not.toContain("Cloudflare Access is set up");
    expect(text(html)).not.toContain("This page came through Cloudflare");
    expect(buttons(html)).toEqual([]);
  });
});

describe("Sign-in card, sign-in off (5.3)", () => {
  const off: Partial<SignInCardViewProps> = {
    state: "off",
    mode: "network",
    since: SINCE,
    addresses: ["bindex.example.com", "192.0.2.10"],
    thisPage: ["192.0.2.10"],
    thisPageView: { reason: "open" },
  };

  it("on a home network says who gets in, with the shield and the words, and lists the addresses", () => {
    const html = card(off);
    const words = text(html);
    expect(html).toContain("lucide-shield-off");
    expect(words).toContain("Sign-in off");
    expect(words).toContain(
      "Since 29 Nov 2026, for a home network. Anything that can reach Bindex, such as any device on your network, can see and change everything in it without a password. Browsers get in at these addresses:",
    );
    expect(words).toContain("bindex.example.com Label address");
    expect(words).toContain("192.0.2.10 This page's address");
    expect(words).toContain(
      "Forgetting an address stops new browsers there. Browsers already open keep working until you sign them out under Browsers with Bindex open, or turn sign-in on.",
    );
    expect(words).toContain(
      "Other addresses show the sign-in page. A sign-in page in front of Bindex, such as Cloudflare Access, keeps asking on its own schedule.",
    );
  });

  it("behind Access names the team", () => {
    const words = text(
      card({
        ...off,
        mode: "access",
        teamDomain: TEAM,
        thisPageView: { reason: "open" },
      }),
    );
    expect(words).toContain(
      `Since 29 Nov 2026, behind Cloudflare Access (${TEAM}). Anyone who passes Access and opens Bindex at these addresses can see and change everything in it without Bindex's password:`,
    );
  });

  it("gives every address a Forget button named for it, and Turn on sign-in as the last button", () => {
    const html = card(off);
    expect(html).toContain('aria-label="Forget bindex.example.com"');
    expect(html).toContain('aria-label="Forget 192.0.2.10"');
    expect(buttons(html).at(-1)).toBe("Turn on sign-in");
    // Forget is a ghost button; none is Index Blue.
    expect(html).not.toContain("bg-accent");
  });

  it("joins the two hints of an address that is both", () => {
    const html = card({
      ...off,
      addresses: ["bindex.example.com"],
      thisPage: ["bindex.example.com"],
    });
    expect(text(html)).toContain(
      "bindex.example.com This page's address · Label address",
    );
  });

  it("with no address says so, and shows no list and no Forget sentence", () => {
    const html = card({ ...off, addresses: [] });
    const words = text(html);
    expect(words).toContain(
      "No address opens without a password now, so every new browser signs in. Add this address, or turn sign-in on.",
    );
    expect(html).not.toContain("Forget");
    expect(words).not.toContain("Forgetting an address");
  });

  it("an address that is new here still asks, and offers Open here without a password", () => {
    const html = card({
      ...off,
      thisPageView: {
        reason: "new-address",
        address: "bindex.local",
        local: false,
      },
    });
    expect(text(html)).toContain(
      "This address, bindex.local, still asks for the password.",
    );
    expect(buttons(html)).toContain("Open here without a password");
  });

  it("an address Bindex could not read is not offered for adding", () => {
    const html = card({
      ...off,
      thisPageView: {
        reason: "new-address",
        address: "this address",
        local: false,
      },
    });
    expect(text(html)).toContain("This address still asks for the password.");
    expect(buttons(html)).not.toContain("Open here without a password");
  });

  it("a page through Cloudflare on a home network says it keeps asking", () => {
    expect(
      text(card({ ...off, thisPageView: { reason: "through-cloudflare" } })),
    ).toContain(
      "This page came through Cloudflare, so it keeps asking for the password: sign-in is off for your home network only.",
    );
  });

  it("a page with no valid Access token says it would ask", () => {
    expect(
      text(
        card({
          ...off,
          mode: "access",
          teamDomain: TEAM,
          thisPageView: { reason: "no-access-token" },
        }),
      ),
    ).toContain(
      "This page did not carry a valid Cloudflare Access token, so this browser would be asked for the password.",
    );
  });

  it("an open address adds no line about this page", () => {
    const words = text(card(off));
    expect(words).not.toContain("still asks for the password");
    expect(words).not.toContain("keeps asking for the password");
  });
});

describe("Sign-in card, the other states", () => {
  it("mismatch after a home-network row and new Access settings", () => {
    const html = card({ state: "mismatch", mode: "network" });
    const words = text(html);
    expect(html).toContain("lucide-shield-off");
    expect(words).toContain("Sign-in off, but closed");
    expect(words).toContain(
      "Sign-in was turned off for a home network, but Cloudflare Access is set up for Bindex now, so no browser gets in without a password. Browsers already open keep working. Turn sign-in on, then off again if you want it.",
    );
    expect(buttons(html)).toEqual(["Turn on sign-in"]);
  });

  it("mismatch after an Access row and changed settings", () => {
    expect(text(card({ state: "mismatch", mode: "access" }))).toContain(
      "Sign-in was turned off behind Cloudflare Access, but Bindex's Cloudflare Access settings have changed since, so no browser gets in without a password. Browsers already open keep working. Turn sign-in on, then off again if you want it.",
    );
  });

  it("forced says it is always needed, with no button", () => {
    const html = card({ state: "forced" });
    expect(text(html)).toContain("Sign-in always needed");
    expect(text(html)).toContain(
      "This server's settings keep sign-in on (BINDEX_SIGN_IN), so it cannot be turned off here.",
    );
    expect(buttons(html)).toEqual([]);
  });

  it("unknown says the setting is unavailable, with no button", () => {
    const html = card({ state: "unknown" });
    expect(text(html)).toContain("Sign-in setting unavailable");
    expect(text(html)).toContain(
      "Bindex could not read this setting just now, so every new browser is asked for the password. Reload the page to try again.",
    );
    expect(buttons(html)).toEqual([]);
  });
});

/** The `checked` attribute, not the checked: variants in the class list. */
const CHECKED = /\schecked(?:=|\s|\/|>)/;

const choice = (over: Partial<AddressChoice>): AddressChoice => ({
  address: "bindex.example.com",
  thisPage: true,
  labelAddress: false,
  kind: "name",
  ticked: true,
  ...over,
});

const dialog = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("Turn off sign-in? (5.2)", () => {
  const candidates = [
    choice({ address: "bindex.example.com", labelAddress: true }),
    choice({
      address: "localhost",
      thisPage: false,
      kind: "local",
      ticked: false,
    }),
    choice({
      address: "192.0.2.10",
      thisPage: false,
      kind: "ip",
      ticked: false,
    }),
  ];

  const home = dialog(
    <TurnOffDialog
      open={false}
      onClose={() => {}}
      offer={{ offer: "network" }}
      candidates={candidates}
      onDone={() => {}}
    />,
  );
  const access = dialog(
    <TurnOffDialog
      open={false}
      onClose={() => {}}
      offer={{ offer: "access", teamDomain: TEAM }}
      candidates={candidates}
      onDone={() => {}}
    />,
  );

  it("on a home network says every device that can reach Bindex gets in, in a callout with its icon", () => {
    const words = text(home);
    expect(words).toContain("Turn off sign-in?");
    expect(words).toContain(
      "Anyone who can reach Bindex at the addresses you choose below will be able to see and change everything in it without a password: parts, places, stock, photos, labels and the printer queue, and have photos read with your Anthropic key. Their changes will be recorded as yours.",
    );
    expect(words).toContain(
      "This is for a home network where you trust every device. The addresses below do not keep anyone out: any phone, computer or smart device on your network, and any program on this computer, can name them and get in without a password. They only stop a website that points a name of its own at Bindex. Requests that come through Cloudflare keep asking for the password. Never use this when Bindex can be reached from the internet through a forwarded port, a public IP address or a proxy other than Cloudflare.",
    );
    expect(home).toContain('role="note"');
    expect(home).toContain("lucide-triangle-alert");
    expect(words).toContain(
      "A script that can reach Bindex can do the same through the parts of the API the screens use, including the full export. Claude (MCP), and the API's settings, printer and token endpoints, keep needing an API token.",
    );
    expect(words).not.toContain("Cloudflare Access's token");
    expect(words).not.toContain("Bindex checks this page's");
  });

  it("behind Access says only a browser Access has signed in, with no home-network callout", () => {
    const words = text(access);
    expect(words).toContain(
      "Anyone who passes Cloudflare Access and opens Bindex at the addresses you choose below will be able to see and change everything in it without Bindex's password: parts, places, stock, photos, labels and the printer queue, and have photos read with your Anthropic key. Their changes will be recorded as yours.",
    );
    expect(words).toContain(
      "Bindex checks Cloudflare Access's token itself before it lets a browser in, so a device on your network that reaches Bindex directly, without Access, still gets the sign-in page.",
    );
    expect(words).toContain(
      "A script that passes Access (with a service token, for example) can use the parts of the API the screens use, including the full export. Claude (MCP), and the API's settings, printer and token endpoints, keep needing an API token.",
    );
    expect(words).toContain(
      "Bindex checks this page's Cloudflare Access token when you press Turn off sign-in.",
    );
    expect(access).not.toContain('role="note"');
    expect(words).not.toContain("home network where you trust every device");
  });

  it("both say what still needs the password", () => {
    for (const html of [home, access]) {
      expect(text(html)).toContain(
        "Your password is still needed to turn sign-in back on, to change the password, to make an API token, to add an address, to change a printer's address or the label address, and to send raw ZPL to a printer.",
      );
    }
  });

  it("has the legend, one box per candidate with its default tick, the field and the buttons", () => {
    expect(text(home)).toContain("Open without a password at");
    const boxes = [...home.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)].map(
      (match) => match[0],
    );
    expect(boxes).toHaveLength(3);
    expect(boxes[0]).toContain('value="bindex.example.com"');
    expect(boxes[0]).toMatch(CHECKED);
    expect(boxes[1]).toContain('value="localhost"');
    expect(boxes[1]).not.toMatch(CHECKED);
    expect(boxes[2]).toContain('value="192.0.2.10"');
    expect(boxes[2]).not.toMatch(CHECKED);
    expect(home).toContain("Your password");
    expect(home).toContain('type="password"');
    expect(home).toContain('autoComplete="current-password"');
    expect(buttons(home)).toEqual(["Cancel", "Turn off sign-in"]);
    // The confirming button is the danger one, never the blue primary.
    expect(home).toContain("bg-danger-fill");
    expect(home).not.toContain("bg-accent");
  });

  it("gives the hints of 5.2 and the proxy warning only to a local name", () => {
    const words = text(home);
    expect(words).toContain(
      "bindex.example.com This page's address and the label address",
    );
    expect(words).toContain("localhost A reverse proxy");
    const occurrences = words.split(LOCAL_ADDRESS_WARNING).length - 1;
    expect(occurrences).toBe(1);
    expect(words).toContain(
      "A reverse proxy on this computer may send this name on every request, and ticking it would open Bindex to every request through that proxy. Tick it only if you open Bindex at this name yourself.",
    );
  });
});

describe("the hints of the boxes", () => {
  it("names this page's address, the label address, or both", () => {
    expect(candidateHint({ thisPage: true, labelAddress: true })).toBe(
      "This page's address and the label address",
    );
    expect(candidateHint({ thisPage: true, labelAddress: false })).toBe(
      "This page's address",
    );
    expect(candidateHint({ thisPage: false, labelAddress: true })).toBe(
      "Label address",
    );
    expect(candidateHint({ thisPage: false, labelAddress: false })).toBeNull();
    expect(addressHint({ thisPage: true, labelAddress: true })).toBe(
      "This page's address · Label address",
    );
  });

  it("formats the date in UTC, in words", () => {
    expect(formatSince(SINCE)).toBe("29 Nov 2026");
    expect(formatSince("2026-01-02T23:59:59.000Z")).toBe("2 Jan 2026");
    expect(formatSince("not a date")).toBe("");
  });

  it("writes all twelve months from its own table, September as Sep", () => {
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
    names.forEach((name, month) => {
      const iso = new Date(Date.UTC(2026, month, 9, 12)).toISOString();
      expect(formatSince(iso)).toBe(`9 ${name} 2026`);
    });
  });

  it("takes the UTC day, not the machine's, at the edges of a day and a year", () => {
    expect(formatSince("2026-09-30T23:59:59.000Z")).toBe("30 Sep 2026");
    expect(formatSince("2027-01-01T00:00:00.000Z")).toBe("1 Jan 2027");
  });
});

describe("Turn on sign-in? (5.4)", () => {
  const html = dialog(
    <TurnOnDialog open={false} onClose={() => {}} onDone={() => {}} />,
  );

  it("says every other browser is signed out, with the iPhone note", () => {
    expect(text(html)).toContain("Turn on sign-in?");
    expect(text(html)).toContain(
      "Every browser and phone will need your password again. All of them except this one are signed out now. (On an iPhone, Safari and Bindex on the Home Screen count as two.)",
    );
  });

  it("has the password field, a Cancel and the one primary button", () => {
    expect(html).toContain("Your password");
    expect(buttons(html)).toEqual(["Cancel", "Turn on sign-in"]);
    expect(html).toContain("bg-accent");
  });
});

describe("Open here without a password? (5.3)", () => {
  const render = (mode: "access" | "network", local = false) =>
    dialog(
      <AddAddressDialog
        open={false}
        onClose={() => {}}
        mode={mode}
        address="bindex.local"
        local={local}
        onDone={() => {}}
      />,
    );

  it("behind Access names the address and what Access passes", () => {
    expect(text(render("access"))).toContain(
      "Anyone who passes Cloudflare Access and opens Bindex at bindex.local will be able to see and change everything in it without Bindex's password.",
    );
  });

  it("on a home network says the address can already be named", () => {
    expect(text(render("network"))).toContain(
      "Anything that can reach Bindex can already name this address. Opening it here lets browsers at bindex.local in without a password.",
    );
  });

  it("adds the proxy line for a local name only, in words that fit a dialog with no box to tick", () => {
    expect(text(render("network", true))).toContain(LOCAL_ADDRESS_ADD_WARNING);
    expect(text(render("network", false))).not.toContain(
      LOCAL_ADDRESS_ADD_WARNING,
    );
    expect(text(render("network", true))).not.toContain("ticking");
    expect(text(render("network", true))).not.toContain("Tick it");
    expect(LOCAL_ADDRESS_ADD_WARNING).toBe(
      "A reverse proxy on this computer may send this name on every request, and opening it here would open Bindex to every request through that proxy. Open it only if you open Bindex at this name yourself.",
    );
  });

  it("has the field, Cancel and Open here as the primary", () => {
    const html = render("network");
    expect(html).toContain("Your password");
    expect(buttons(html)).toEqual(["Cancel", "Open here"]);
    expect(html).toContain("bg-accent");
  });
});
