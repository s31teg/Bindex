import { cell, createBox, createItem, tag } from "./support/data";
import { e2eEnv } from "./support/env";
import { rpc } from "./support/mcp";
import { expect, test } from "./support/test";

/**
 * Flow 13: a read token made in Settings, used with the REST API and the MCP
 * endpoint, and then revoked.
 */
test("API and MCP: a read token, shown once, then revoked", async ({
  app,
  page,
  playwright,
}) => {
  const id = tag();
  const name = `Neodymium magnet ${id}`;
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Token box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name,
    spec: "6 x 3 mm",
    placement: { locationId: cell(box, "A1").id, quantity: 38 },
  });

  // A client with no browser session: only a token can get in.
  const client = await playwright.request.newContext({
    baseURL: e2eEnv("E2E_APP_URL"),
  });

  try {
    // Create the token in Settings: it is shown once.
    await app.visit("/settings/api");
    await expect(
      page.getByRole("heading", { name: "API & MCP", level: 1 }),
    ).toBeVisible();
    await page.getByRole("button", { name: "New token" }).click();
    const dialog = page.getByRole("dialog", { name: "New token" });
    await dialog.getByLabel("Name").fill(`e2e read ${id}`);
    await expect(dialog.getByRole("checkbox", { name: /^read/ })).toBeChecked();
    await expect(
      dialog.getByRole("checkbox", { name: /^write/ }),
    ).not.toBeChecked();
    await dialog.getByRole("button", { name: "Create token" }).click();

    const shown = page.getByRole("dialog", { name: "Copy your token" });
    await expect(shown).toContainText("This token will not be shown again.");
    // Focus moved to the dialog's new title: a screen reader is told the secret is on screen.
    await expect
      .poll(() =>
        page.evaluate(() =>
          document
            .querySelector("dialog[open]")
            ?.contains(document.activeElement),
        ),
      )
      .toBe(true);
    await expect(
      page.getByRole("heading", { name: "Copy your token" }),
    ).toBeFocused();
    const token = (await shown.locator("code").innerText()).trim();
    expect(token).toMatch(/^bdx_[A-Za-z0-9]+_[A-Za-z0-9_-]{20,}$/);
    await shown.getByRole("button", { name: "Done" }).click();
    await expect(shown).toBeHidden();

    // The list keeps only the start of it, never the whole token.
    const row = page
      .getByRole("list", { name: "API tokens" })
      .getByRole("listitem")
      .filter({ hasText: `e2e read ${id}` });
    await expect(row).toContainText("Scopes: read");
    await expect(row).toContainText(`${token.slice(0, 12)}…`);
    await expect(row).not.toContainText(token);
    await page.reload();
    await app.hydrated();
    await expect(page.getByText(token)).toHaveCount(0);

    // REST: with the token the part is found; without it the answer is 401.
    const auth = { authorization: `Bearer ${token}` };
    const found = await client.get(
      `/api/v1/items?q=${encodeURIComponent(name)}`,
      { headers: auth },
    );
    expect(found.status()).toBe(200);
    const body = (await found.json()) as {
      items: { code: string; name: string; quantity: number }[];
    };
    const hit = body.items.find((entry) => entry.code === item.code);
    expect(hit?.name).toBe(name);
    expect(hit?.quantity).toBe(38);
    expect(
      (
        await client.get(`/api/v1/items?q=${encodeURIComponent(name)}`)
      ).status(),
    ).toBe(401);
    // A read token cannot write.
    const write = await client.post("/api/v1/stock/adjust", {
      headers: auth,
      data: { itemId: item.code, delta: -1, reason: "consume" },
    });
    expect(write.status()).toBe(403);

    // MCP: tools/list and a tools/call of the search tool.
    const listed = await rpc(client, token, "tools/list");
    expect(listed.status).toBe(200);
    const names = listed.answer?.result?.tools?.map((tool) => tool.name) ?? [];
    expect(names).toContain("search_parts");
    expect(names).toContain("get_item");
    const called = await rpc(client, token, "tools/call", {
      name: "search_parts",
      arguments: { query: name },
    });
    expect(called.status).toBe(200);
    expect(called.answer?.result?.isError).toBeFalsy();
    const first = called.answer?.result?.structuredContent?.items?.find(
      (entry) => entry.code === item.code,
    );
    expect(first?.name).toBe(name);
    expect(called.answer?.result?.content?.[0]?.text).toContain(name);
    expect((await rpc(client, null, "tools/list")).status).toBe(401);

    // Revoke it: both doors close.
    await page.getByRole("button", { name: `Revoke e2e read ${id}` }).click();
    const confirm = page.getByRole("dialog", {
      name: `Revoke e2e read ${id}?`,
    });
    await confirm.getByRole("button", { name: "Revoke token" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: `Revoked e2e read ${id}.` }),
    ).toBeVisible();
    await expect(row).toHaveCount(0);
    expect(
      (
        await client.get(`/api/v1/items?q=${encodeURIComponent(name)}`, {
          headers: auth,
        })
      ).status(),
    ).toBe(401);
    expect((await rpc(client, token, "tools/list")).status).toBe(401);
  } finally {
    await client.dispose();
  }
});
