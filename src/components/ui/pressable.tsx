import type { Route } from "next";
import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";

type AnchorProps = ComponentPropsWithoutRef<"a">;
type ButtonProps = ComponentPropsWithoutRef<"button">;

/** What a screen reader is told of a link that leaves for a new tab. */
export const NEW_TAB_WORDS = " (opens in a new tab)";

/** Next's `onNavigate`: called for a client-side navigation; `preventDefault()` cancels it. */
export type NavigateHandler = (event: { preventDefault(): void }) => void;

/** What an in-app link can be told beyond its address. */
export type LinkNavigation = {
  /** Replace the current entry instead of pushing one. */
  replace?: boolean;
  /** Next's scroll handling; false keeps the page where it is. */
  scroll?: boolean;
  onNavigate?: NavigateHandler;
};

/**
 * Internal: renders a real <a href> (next/link for in-app paths) when given
 * an href and a real <button> otherwise. A disabled link has no href and
 * says so with aria-disabled. An in-app link can `replace` the entry instead
 * of pushing one, keep `scroll` where it is, and hear its `onNavigate`; a link
 * that opens a new tab says so to a screen reader (NEW_TAB_WORDS).
 */
export type PressableProps =
  | ({ href: string; disabled?: boolean } & LinkNavigation &
      Omit<AnchorProps, "href">)
  | ({ href?: undefined } & ButtonProps);

export function Pressable(props: PressableProps) {
  if (props.href !== undefined) {
    const { href, disabled, replace, scroll, onNavigate, children, ...rest } =
      props;
    if (disabled) {
      return (
        // biome-ignore lint/a11y/useSemanticElements: an <a> without href has no link role of its own
        <a {...rest} role="link" aria-disabled="true">
          {children}
        </a>
      );
    }
    const opensNewTab = rest.target === "_blank";
    const named = opensNewTab && rest["aria-label"] !== undefined;
    const anchorProps = named
      ? { ...rest, "aria-label": `${rest["aria-label"]}${NEW_TAB_WORDS}` }
      : rest;
    const content = (
      <>
        {children}
        {opensNewTab && !named && (
          <span className="sr-only">{NEW_TAB_WORDS}</span>
        )}
      </>
    );
    const internal = href.startsWith("/") || href.startsWith("#");
    return internal ? (
      <Link
        href={href as Route}
        {...anchorProps}
        {...(replace ? { replace: true } : {})}
        {...(scroll === undefined ? {} : { scroll })}
        {...(onNavigate ? { onNavigate } : {})}
      >
        {content}
      </Link>
    ) : (
      <a href={href} {...anchorProps}>
        {content}
      </a>
    );
  }
  const { type = "button", children, ...rest } = props;
  return (
    <button type={type} {...rest}>
      {children}
    </button>
  );
}
