import { beforeEach, describe, expect, it } from "vitest";
import { reopensWithoutPassword } from "@/components/account/sign-in-view";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeUser } from "../../../test/helpers/factories";
import {
  networkRow,
  OPEN_HOST,
  writeSignInRow,
} from "../../../test/helpers/sign-in";
import type { AddressCandidate } from "./sign-in";
import {
  describeThisPage,
  loadSignInCard,
  opensWithoutPassword,
  passwordAskedNow,
} from "./sign-in-page";

const t = setupTestDb();
beforeEach(async () => {
  await resetData(t.db);
});

const at = (host: string, extra: Record<string, string> = {}) =>
  new Headers({ host, ...extra });

describe("passwordAskedNow", () => {
  it("is false while sign-in is needed, so no form shows the field", async () => {
    await makeUser(t.db);
    expect(await passwordAskedNow(t.db)).toBe(false);
  });

  it("is true while sign-in is off", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    expect(await passwordAskedNow(t.db)).toBe(true);
  });

  it("is true for a row whose mode no longer matches the Access settings (mismatch)", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const previous = process.env.BINDEX_ACCESS_TEAM_DOMAIN;
    const previousAud = process.env.BINDEX_ACCESS_AUD;
    process.env.BINDEX_ACCESS_TEAM_DOMAIN = "example-team.cloudflareaccess.com";
    process.env.BINDEX_ACCESS_AUD = "a".repeat(64);
    try {
      expect(await passwordAskedNow(t.db)).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.BINDEX_ACCESS_TEAM_DOMAIN;
      else process.env.BINDEX_ACCESS_TEAM_DOMAIN = previous;
      if (previousAud === undefined) delete process.env.BINDEX_ACCESS_AUD;
      else process.env.BINDEX_ACCESS_AUD = previousAud;
    }
  });

  it("is false while the environment keeps sign-in on", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    process.env.BINDEX_SIGN_IN = "always";
    try {
      expect(await passwordAskedNow(t.db)).toBe(false);
    } finally {
      delete process.env.BINDEX_SIGN_IN;
    }
  });
});

describe("describeThisPage", () => {
  const candidates: AddressCandidate[] = [
    {
      address: "localhost",
      thisPage: true,
      labelAddress: false,
      kind: "local",
      ticked: false,
    },
  ];

  it("reads each refusal in the card's words", () => {
    expect(describeThisPage({ open: true, ownerId: "o" }, candidates)).toEqual({
      reason: "open",
    });
    expect(
      describeThisPage(
        { open: false, reason: "new-address", address: "localhost" },
        candidates,
      ),
    ).toEqual({ reason: "new-address", address: "localhost", local: true });
    expect(
      describeThisPage(
        { open: false, reason: "new-address", address: "bindex.local" },
        candidates,
      ),
    ).toEqual({ reason: "new-address", address: "bindex.local", local: false });
    expect(
      describeThisPage({ open: false, reason: "through-cloudflare" }, []),
    ).toEqual({ reason: "through-cloudflare" });
    expect(
      describeThisPage(
        { open: false, reason: "no-access-token", check: "missing" },
        [],
      ),
    ).toEqual({ reason: "no-access-token" });
    expect(
      describeThisPage({ open: false, reason: "access-changed" }, []),
    ).toEqual({ reason: "other" });
  });
});

describe("loadSignInCard", () => {
  it("while sign-in is needed offers the switch on a home network and lists no address", async () => {
    await makeUser(t.db);
    const { props } = await loadSignInCard(t.db, at("192.0.2.10:3060"));
    expect(props.state).toBe("needed");
    expect(props.offer).toEqual({ offer: "network" });
    expect(props.addresses).toEqual([]);
    expect(props.thisPageView).toBeNull();
    expect(props.thisPage).toEqual(["192.0.2.10"]);
    expect(props.candidates.map((c) => c.address)).toContain("192.0.2.10");
  });

  it("while off lists the stored addresses and says this page's own address opens", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id, [OPEN_HOST, "192.0.2.10"]));
    const { props, state } = await loadSignInCard(t.db, at("192.0.2.10:3060"));
    expect(state.state).toBe("off");
    expect(props.state).toBe("off");
    expect(props.mode).toBe("network");
    expect(props.addresses).toEqual([OPEN_HOST, "192.0.2.10"]);
    expect(props.since).toBe("2026-11-29T10:00:00.000Z");
    expect(props.thisPageView).toEqual({ reason: "open" });
  });

  it("while off at an address that is not listed says so, naming it", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const { props } = await loadSignInCard(t.db, at("bindex.local"));
    expect(props.thisPageView).toEqual({
      reason: "new-address",
      address: "bindex.local",
      local: false,
    });
  });

  it("while off, a page through Cloudflare keeps asking, in the card's words", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    const { props } = await loadSignInCard(
      t.db,
      at(OPEN_HOST, { "cf-ray": "abc" }),
    );
    expect(props.thisPageView).toEqual({ reason: "through-cloudflare" });
    expect(props.offer).toEqual({ offer: "none", why: "through-cloudflare" });
  });
});

describe("opensWithoutPassword and Sign out", () => {
  it("is false while sign-in is needed, so Sign out stays", async () => {
    await makeUser(t.db);
    expect(await opensWithoutPassword(t.db, at(OPEN_HOST))).toBe(false);
    const card = await loadSignInCard(t.db, at(OPEN_HOST));
    expect(reopensWithoutPassword(card.props.thisPageView)).toBe(false);
  });

  it("is true while off at a listed address: Sign out is hidden", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    expect(await opensWithoutPassword(t.db, at(OPEN_HOST))).toBe(true);
    const card = await loadSignInCard(t.db, at(OPEN_HOST));
    expect(reopensWithoutPassword(card.props.thisPageView)).toBe(true);
  });

  it("is false while off at an address that is not listed: that browser keeps Sign out", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    expect(await opensWithoutPassword(t.db, at("127.0.0.1:3000"))).toBe(false);
    const card = await loadSignInCard(t.db, at("127.0.0.1:3000"));
    expect(reopensWithoutPassword(card.props.thisPageView)).toBe(false);
  });

  it("is false while off through Cloudflare on a home network", async () => {
    const user = await makeUser(t.db);
    await writeSignInRow(t.db, networkRow(user.id));
    expect(
      await opensWithoutPassword(t.db, at(OPEN_HOST, { "cf-ray": "x" })),
    ).toBe(false);
  });
});
