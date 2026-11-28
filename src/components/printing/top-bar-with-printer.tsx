"use client";

import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import {
  topBarAddVariantForPath,
  topBarSearchForPath,
} from "@/components/nav-items";
import { TopBar } from "@/components/top-bar";

/**
 * The shell's desktop top bar with the printer chip in its slot. It does what
 * ActiveTopBar does (reads the pathname for the "Add item" variant) and adds
 * the chip, which the layout passes in as a server-rendered element.
 */
export function TopBarWithPrinter({ printer }: { printer: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  return (
    <TopBar
      printer={printer}
      addVariant={topBarAddVariantForPath(pathname, search)}
      {...topBarSearchForPath(pathname, search)}
    />
  );
}
