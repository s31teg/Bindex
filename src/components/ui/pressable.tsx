import type { Route } from "next";
import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";

type AnchorProps = ComponentPropsWithoutRef<"a">;
type ButtonProps = ComponentPropsWithoutRef<"button">;

/**
 * Internal: renders a real <a href> (next/link for in-app paths) when given
 * an href and a real <button> otherwise. A disabled link has no href and
 * says so with aria-disabled.
 */
export type PressableProps =
  | ({ href: string; disabled?: boolean } & Omit<AnchorProps, "href">)
  | ({ href?: undefined } & ButtonProps);

export function Pressable(props: PressableProps) {
  if (props.href !== undefined) {
    const { href, disabled, children, ...rest } = props;
    if (disabled) {
      return (
        // biome-ignore lint/a11y/useSemanticElements: an <a> without href has no link role of its own
        <a {...rest} role="link" aria-disabled="true">
          {children}
        </a>
      );
    }
    const internal = href.startsWith("/") || href.startsWith("#");
    return internal ? (
      <Link href={href as Route} {...rest}>
        {children}
      </Link>
    ) : (
      <a href={href} {...rest}>
        {children}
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
