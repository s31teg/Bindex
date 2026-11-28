import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTICE_COPY } from "./copy";
import { FreshnessNotice } from "./freshness-notice";
import { UpdateScreen } from "./update-screen";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("FreshnessNotice, as the server renders it", () => {
  it("shows nothing and takes no room in the normal case", () => {
    vi.stubEnv("BINDEX_BUILD_ID", "build-a");
    const html = renderToStaticMarkup(<FreshnessNotice />);
    expect(html).toContain('data-build-id="build-a"');
    expect(html).toContain('data-notice="none"');
    expect(html).toContain('class="contents"');
    expect(html).not.toContain("<dialog");
    expect(html).not.toContain("Reload");
  });

  it("holds an empty id when the build has none", () => {
    vi.stubEnv("BINDEX_BUILD_ID", "");
    expect(renderToStaticMarkup(<FreshnessNotice />)).toContain(
      'data-build-id=""',
    );
  });
});

describe("the words of the notice", () => {
  it("are the two forms the design asks for", () => {
    expect(NOTICE_COPY.updated.title).toBe("Bindex was updated");
    expect(NOTICE_COPY.updated.text).toBe(
      "This page is from before the update, so its buttons no longer work. Reload to carry on. Anything typed here and not yet saved is lost when you reload.",
    );
    expect(NOTICE_COPY["signed-out"].title).toBe("Sign in again");
    expect(NOTICE_COPY["signed-out"].text).toBe(
      "The sign-in page in front of Bindex has signed you out, so nothing on this page reaches Bindex. Reload to sign in.",
    );
  });
});

describe("UpdateScreen", () => {
  it.each([
    true,
    false,
  ])("says Bindex was updated and offers Reload (framed: %s)", (framed) => {
    const html = renderToStaticMarkup(<UpdateScreen framed={framed} />);
    expect(html).toContain("Bindex was updated");
    expect(html).toContain("Reload");
    expect(html).not.toContain("Something went wrong");
  });
});
