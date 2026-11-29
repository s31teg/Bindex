import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignOutButton } from "@/components/account/sign-out-button";
import { MoreAccountRowView } from "./more-account-row";

describe("MoreAccountRowView", () => {
  it("off: the Sign-in is off row, with the shield, leading to Account, and no Sign out", () => {
    const html = renderToStaticMarkup(<MoreAccountRowView off />);
    expect(html).toContain('href="/settings/account"');
    expect(html).toContain("Sign-in is off");
    expect(html).toContain("Opens without a password: see who can get in");
    expect(html).toContain("lucide-shield-off");
    expect(html).not.toContain("Sign out");
    expect(html).toContain("min-h-18");
  });

  it("not off: exactly today's Sign out row markup", () => {
    const html = renderToStaticMarkup(<MoreAccountRowView off={false} />);
    const today = renderToStaticMarkup(
      <li className="m-0 flex">
        <div className="flex-1">
          <SignOutButton variant="row" />
        </div>
      </li>,
    );
    expect(html).toBe(today);
    expect(html).toContain("Sign out");
  });
});
