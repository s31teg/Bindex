import "server-only";
import { TOOL_NAMES } from "@/server/mcp";

export type McpToolRow = {
  name: string;
  /** What a token needs: read tools never change anything, write tools can, print tools need the print scope. */
  access: "read" | "write" | "print";
  description: string;
};

/** One line per tool, from docs/mcp.md. A test fails when a tool has no line. */
export const TOOL_DESCRIPTIONS: Record<string, string> = {
  search_parts:
    "Find parts and tools by words, size, short code, product code or a remembered barcode, and places whose loose contents match.",
  get_item:
    "One item in full: every place, supplier links and recent movements.",
  list_locations:
    "Browse rooms, cabinets, drawers, boxes and bags with item counts.",
  get_location_contents: "What is in one place, its loose contents too.",
  check_availability:
    "Check a parts list against stock and say what to reorder.",
  low_stock: "Items at or below their minimum, worst first.",
  reorder_list: "What to buy, with supplier link and packs to order.",
  adjust_stock: "Record usage, a delivery or a correction.",
  move_stock: "Move a quantity from one place to another.",
  add_item: "Create a part or tool, with its place and supplier link.",
  print_label:
    "Print a QR label for an item or a place. Needs the print scope.",
};

/** The tools Claude can use, read tools first, in the order the server lists them. */
export function mcpToolRows(): McpToolRow[] {
  const describe = (name: string) => TOOL_DESCRIPTIONS[name] ?? "";
  return [
    ...TOOL_NAMES.read.map((name) => ({
      name,
      access: "read" as const,
      description: describe(name),
    })),
    ...TOOL_NAMES.write.map((name) => ({
      name,
      access: "write" as const,
      description: describe(name),
    })),
    ...TOOL_NAMES.print.map((name) => ({
      name,
      access: "print" as const,
      description: describe(name),
    })),
  ];
}
