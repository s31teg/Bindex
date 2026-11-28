import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * End-to-end check of the request gate against a real production build. The
 * unit tests call proxy() directly and so never run Next's proxy adapter,
 * which is where a relative `Location` on the redirect used to throw
 * ERR_INVALID_URL and answer 500.
 *
 * It runs `next build` and `next start`, which is slow and cannot run beside
 * another build in the same checkout, so it is opt-in:
 *
 *   BINDEX_BUILD_TEST=1 npx vitest run src/proxy.build.test.ts
 *
 * Set BINDEX_BUILD_TEST_DIR to build in a copy of the repository instead of
 * this checkout. No DATABASE_URL is passed: the gate needs no database.
 */

const enabled = process.env.BINDEX_BUILD_TEST === "1";
const root =
  process.env.BINDEX_BUILD_TEST_DIR ??
  fileURLToPath(new URL("..", import.meta.url));

const childEnv = (): NodeJS.ProcessEnv => {
  const {
    DATABASE_URL: _database,
    TEST_DATABASE_URL: _testDatabase,
    ...rest
  } = process.env;
  return { ...rest, NODE_ENV: "production" } as NodeJS.ProcessEnv;
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

describe.skipIf(!enabled)("the request gate in a production build", () => {
  let server: ChildProcess | undefined;
  let log = "";
  let base = "";

  beforeAll(async () => {
    const build = spawnSync("npx", ["next", "build"], {
      cwd: root,
      env: childEnv(),
      encoding: "utf8",
    });
    expect(build.status, `${build.stdout}\n${build.stderr}`).toBe(0);

    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    server = spawn(
      "npx",
      ["next", "start", "-H", "127.0.0.1", "-p", String(port)],
      { cwd: root, env: childEnv() },
    );
    server.stdout?.on("data", (chunk) => {
      log += String(chunk);
    });
    server.stderr?.on("data", (chunk) => {
      log += String(chunk);
    });

    const deadline = Date.now() + 60_000;
    for (;;) {
      try {
        await fetch(`${base}/login`, { redirect: "manual" });
        break;
      } catch {
        if (Date.now() > deadline)
          throw new Error(`server did not start\n${log}`);
        await new Promise((done) => setTimeout(done, 250));
      }
    }
  }, 600_000);

  afterAll(() => {
    server?.kill("SIGTERM");
  });

  const get = (path: string, cookie?: string) =>
    fetch(`${base}${path}`, {
      redirect: "manual",
      headers: cookie ? { cookie } : {},
    });

  it("redirects a signed-out request for a page to /login, not a 500", async () => {
    const cases: Array<[string, string]> = [
      ["/", "/login?next=%2F"],
      ["/inventory?q=m3", "/login?next=%2Finventory%3Fq%3Dm3"],
      ["/I/ABC123", "/login?next=%2FI%2FABC123"],
      ["/media/a.jpg", "/login?next=%2Fmedia%2Fa.jpg"],
    ];
    for (const [path, location] of cases) {
      const response = await get(path);
      expect(response.status, `${path}\n${log}`).toBe(307);
      expect(response.headers.get("location"), path).toBe(location);
    }
  });

  it("gates a path that merely starts like an excluded one", async () => {
    const response = await get("/favicon.icoX/secret");
    expect(response.status).toBe(307);
  });

  it("treats a garbage cookie as signed out and deletes it", async () => {
    const response = await get("/inventory", "bindex_session=garbage");
    expect(response.status).toBe(307);
    expect(response.headers.get("set-cookie") ?? "").toContain("Max-Age=0");
  });

  it("answers the public pages without a redirect", async () => {
    const response = await get("/login");
    expect(response.status).not.toBe(307);
    expect(response.status).toBeLessThan(500);
  });
});
