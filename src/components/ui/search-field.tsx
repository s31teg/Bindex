import { Search, X } from "lucide-react";
import type { ComponentPropsWithoutRef, Ref } from "react";
import { useId } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";
import { IconButton } from "./icon-button";
import { VisuallyHidden } from "./visually-hidden";

export type SearchFieldProps = Omit<
  ComponentPropsWithoutRef<"input">,
  "id" | "type"
> & {
  /** Accessible label (visually hidden), for example "Search inventory". */
  label: string;
  /** A formatted result count shown at the right, for example "3 parts". */
  resultCount?: string;
  /** Shows a 44 px clear button when there is a value. */
  onClear?: () => void;
  wrapperClassName?: string;
  /** The input element, for a caller that needs to read or focus it. */
  inputRef?: Ref<HTMLInputElement>;
};

/**
 * A 48 px search field: leading icon, a result count in a polite live region
 * (an always-mounted <output>, so screen readers hear "4 results" as it
 * changes; update it once the results settle, not on every key), 44 px clear
 * button.
 * Input text is 16 px so iOS does not zoom. The focus ring is drawn on the
 * wrapper.
 */
export function SearchField({
  label,
  resultCount,
  onClear,
  wrapperClassName,
  inputRef,
  className,
  placeholder = "Name, spec or code",
  ...rest
}: SearchFieldProps) {
  const id = useId();
  const hasValue = rest.value !== undefined && String(rest.value) !== "";
  return (
    <div
      className={cx(
        "box-border flex h-12 w-full items-center gap-2 rounded-md border border-wall bg-surface pl-3 text-ink has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus",
        wrapperClassName,
      )}
    >
      <Icon icon={Search} size={20} className="text-muted" />
      <VisuallyHidden>
        <label htmlFor={id}>{label}</label>
      </VisuallyHidden>
      <input
        autoComplete="off"
        {...rest}
        ref={inputRef}
        id={id}
        type="search"
        placeholder={placeholder}
        className={cx(
          "type-body h-11 min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 text-ink outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
          className,
        )}
      />
      {/* Always mounted, so a change of text is announced politely (an <output> is a status region). */}
      <output
        aria-live="polite"
        aria-atomic="true"
        className="type-code whitespace-nowrap text-muted empty:-ml-2"
      >
        {resultCount}
      </output>
      {onClear && hasValue ? (
        <IconButton icon={X} label="Clear search" onClick={onClear} />
      ) : (
        <span className="w-1 flex-none" aria-hidden="true" />
      )}
    </div>
  );
}
