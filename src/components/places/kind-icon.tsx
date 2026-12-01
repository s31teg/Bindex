import {
  Archive,
  LayoutGrid,
  type LucideIcon,
  MapPin,
  PackageOpen,
  ShoppingBag,
} from "lucide-react";
import { Icon, type IconSize } from "@/components/ui";
import type { LocationKind } from "@/lib/domain";

/**
 * Only icons from the published set (design/icons): Archive is the drawer,
 * Layout grid is anything divided into compartments, Map pin is a place,
 * Package open is a storage box and Shopping bag is a bag. The kind itself is
 * always named in words beside the icon.
 */
const KIND_ICON: Record<LocationKind, LucideIcon> = {
  room: MapPin,
  cabinet: LayoutGrid,
  drawer: Archive,
  shelf: MapPin,
  box: LayoutGrid,
  compartment: LayoutGrid,
  other: MapPin,
  storage_box: PackageOpen,
  bag: ShoppingBag,
};

/** The icon of a place kind. Decorative: the kind is always named in words nearby. */
export function KindIcon({
  kind,
  size = 24,
  className,
}: {
  kind: LocationKind;
  size?: IconSize;
  className?: string;
}) {
  return <Icon icon={KIND_ICON[kind]} size={size} className={className} />;
}
