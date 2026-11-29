import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const text = readFileSync(
  fileURLToPath(new URL("../.env.example", import.meta.url)),
  "utf8",
);
const lines = text.split("\n");

describe(".env.example", () => {
  it("ships POSTGRES_PASSWORD empty, so a copied file cannot deploy with a known password", () => {
    // Compose's ${POSTGRES_PASSWORD:?...} rejects an empty value.
    expect(lines).toContain("POSTGRES_PASSWORD=");
    expect(lines.filter((l) => l.startsWith("POSTGRES_PASSWORD="))).toEqual([
      "POSTGRES_PASSWORD=",
    ]);
  });

  it("has no uncommented value other than POSTGRES_PASSWORD", () => {
    const active = lines.filter((l) => /^[A-Z_]+=/.test(l));
    expect(active).toEqual(["POSTGRES_PASSWORD="]);
  });

  it("documents binding the published port to the loopback address behind a proxy", () => {
    expect(text).toContain("# BINDEX_PORT=127.0.0.1:3060");
    expect(text).toContain("# BINDEX_PORT=3060");
  });

  it("documents DB_WAIT_SECONDS as something Compose passes on", () => {
    expect(lines).toContain("# DB_WAIT_SECONDS=60");
    expect(text).not.toMatch(/Compose does not pass/);
    expect(text).toMatch(/Compose passes it to the migrate/);
  });

  it("documents that no proxy is trusted by default", () => {
    expect(lines).toContain("# TRUSTED_PROXY_HOPS=0");
    expect(text).not.toContain("# TRUSTED_PROXY_HOPS=1");
  });
});

describe("docker-compose.yml", () => {
  const compose = readFileSync(
    fileURLToPath(new URL("../docker-compose.yml", import.meta.url)),
    "utf8",
  );

  it("publishes the app port through BINDEX_PORT, so an address can be given", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a Compose variable
    expect(compose).toContain('- "${BINDEX_PORT:-3060}:3000"');
  });

  it("passes DB_WAIT_SECONDS to the migrate service, defaulting to 60", () => {
    const migrate = compose.slice(
      compose.indexOf("\n  migrate:"),
      compose.indexOf("\n  app:"),
    );
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a Compose variable
    expect(migrate).toContain("DB_WAIT_SECONDS: ${DB_WAIT_SECONDS:-60}");
  });

  it("trusts no proxy unless asked", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a Compose variable
    expect(compose).toContain("TRUSTED_PROXY_HOPS: ${TRUSTED_PROXY_HOPS:-0}");
  });
});

describe("the sign-in variables", () => {
  const compose = readFileSync(
    fileURLToPath(new URL("../docker-compose.yml", import.meta.url)),
    "utf8",
  );

  it("documents BINDEX_SIGN_IN and both BINDEX_ACCESS_* as optional and commented", () => {
    expect(lines).toContain("# BINDEX_SIGN_IN=always");
    expect(lines).toContain(
      "# BINDEX_ACCESS_TEAM_DOMAIN=example-team.cloudflareaccess.com",
    );
    expect(lines).toContain("# BINDEX_ACCESS_AUD=");
    // None is set in the file: an instance that copies it behaves as before.
    expect(lines.filter((l) => /^BINDEX_(SIGN_IN|ACCESS_)/.test(l))).toEqual(
      [],
    );
    expect(text).toMatch(/No value turns sign-in\s+# off/);
    expect(text).toContain("Set both or neither");
  });

  it("passes all three to the app, each empty by default", () => {
    const app = compose.slice(
      compose.indexOf("\n  app:"),
      compose.indexOf("\n  backup:"),
    );
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a Compose variable
    expect(app).toContain("BINDEX_SIGN_IN: ${BINDEX_SIGN_IN:-}");
    expect(app).toContain(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a Compose variable
      "BINDEX_ACCESS_TEAM_DOMAIN: ${BINDEX_ACCESS_TEAM_DOMAIN:-}",
    );
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a Compose variable
    expect(app).toContain("BINDEX_ACCESS_AUD: ${BINDEX_ACCESS_AUD:-}");
    // None of the services that do not serve pages needs them.
    expect(compose.slice(0, compose.indexOf("\n  app:"))).not.toContain(
      "BINDEX_SIGN_IN",
    );
  });
});
