import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NoScriptNotice, NoScriptReveal } from "@/components/no-script-notice";
import AuthLayout from "./layout";

describe("the sign-in and setup layout without scripts", () => {
  const html = renderToStaticMarkup(
    createElement(AuthLayout, null, createElement("p", null, "form")),
  );

  it("reveals the streamed form and drops the placeholder, inside a noscript", () => {
    expect(html).toMatch(/<noscript><style>[^<]*<\/style><\/noscript>/);
    expect(html).toContain('div[hidden][id^="S:"]{display:block!important}');
    expect(html).toContain("[data-skeleton]{display:none!important}");
  });

  it("lays the revealed pieces out as one card under the lockup", () => {
    expect(html).toContain("[data-auth-shell]{min-height:0!important");
    expect(html).toContain('div[hidden][id^="S:"]>form{');
    expect(html).toContain('data-auth-shell=""');
  });

  it("still has the lockup and the one main landmark", () => {
    expect(html).toContain("<main");
    expect(html.match(/<main/g)).toHaveLength(1);
  });
});

describe("NoScriptReveal", () => {
  it("is only the rules, with no notice, so it fits a page that has no shell", () => {
    const html = renderToStaticMarkup(createElement(NoScriptReveal));
    expect(html).toContain("[data-skeleton]{display:none!important}");
    expect(html).not.toContain("JavaScript is off");
    expect(html).not.toContain("<p");
  });

  it("the signed-in shell's notice still carries the rules and its sentence", () => {
    const html = renderToStaticMarkup(createElement(NoScriptNotice));
    expect(html).toContain("[data-skeleton]{display:none!important}");
    expect(html).toContain("JavaScript is off");
  });
});
