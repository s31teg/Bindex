import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { LABEL_SIZES } from "@/lib/labels/sizes";
import { RollMismatchError, ValidationError } from "@/server/errors";
import { printLabels } from "@/server/printing/jobs";
import { defineTool, type ToolEnv, ToolFailure } from "../kit";
import { requireItemId, requirePlace } from "./refs";

export function registerPrintTools(server: McpServer, env: ToolEnv): void {
  defineTool(server, env, {
    name: "print_label",
    title: "Print a label",
    description:
      "Print a thermal QR label for one item or one place on the workshop label printer, so it can be stuck on a bag, box or drawer. A storage box and each bag in it have labels of their own: one call prints one. Give exactly one of itemId or locationId. Only call it when the owner asked for a label. It physically prints, and calling it again prints again, so do not retry after a success. The default label is 35x15 (mm); use 50x40 only when the owner asked for a large label.",
    scope: "print",
    inputSchema: z.object({
      itemId: z
        .string()
        .max(100)
        .optional()
        .describe(
          "The item to label (id or short code). Give this or locationId.",
        ),
      locationId: z
        .string()
        .max(100)
        .optional()
        .describe(
          "The place to label (id or short code). Give this or itemId.",
        ),
      copies: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("How many identical labels. Default 1."),
      size: z
        .enum(LABEL_SIZES)
        .optional()
        .describe(
          "The label size in mm: 35x15 (default) or 50x40. Use 50x40 only when the owner asked for a large label.",
        ),
    }),
    outputSchema: z.object({
      status: z.enum(["sent", "pending"]),
      jobId: z.number().int(),
      target: z.enum(["item", "place"]),
      targetId: z.string(),
      copies: z.number().int(),
      size: z.enum(LABEL_SIZES),
      printerId: z.string(),
    }),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    run: async (input, { db, principal }) => {
      if (Boolean(input.itemId) === Boolean(input.locationId)) {
        throw new ValidationError("Give exactly one of itemId or locationId");
      }
      const copies = input.copies ?? 1;
      const size = input.size ?? "35x15";
      const isItem = Boolean(input.itemId);
      const targetId = isItem
        ? await requireItemId(db, input.itemId as string)
        : (await requirePlace(db, input.locationId as string)).id;
      const target = isItem ? { itemId: targetId } : { locationId: targetId };
      let result: Awaited<ReturnType<typeof printLabels>>;
      try {
        result = await printLabels(db, {
          targets: [{ ...target, copies }],
          size,
          actor: principal.label,
        });
      } catch (error) {
        // Refused before anything was recorded or sent: the roll in the printer is the other size.
        if (error instanceof RollMismatchError) {
          throw new ToolFailure(
            `Nothing was printed. ${error.message} Ask the owner to load that roll and set it in Printer settings; do not call print_label again until they have.`,
          );
        }
        throw error;
      }
      const job = result.jobs[0];
      if (!job) throw new ToolFailure("No label job was created.");
      if (job.status === "failed") {
        throw new ToolFailure(
          `The label was not printed: ${job.error ?? "the printer did not accept it"}. The job is waiting in the print tray in the Bindex app, where the owner can retry it once the printer is ready. Do not call print_label again.`,
        );
      }
      const status =
        job.status === "sent" ? ("sent" as const) : ("pending" as const);
      return {
        data: {
          status,
          jobId: job.id,
          target: isItem ? ("item" as const) : ("place" as const),
          targetId,
          copies,
          size,
          printerId: result.printerId,
        },
        text:
          (status === "sent"
            ? `Sent ${copies} label${copies === 1 ? "" : "s"}${size === "50x40" ? " (50 × 40 mm)" : ""} to the printer.`
            : `The label job is queued (status ${job.status}); check the print tray in the Bindex app.`) +
          (result.warnings.length > 0
            ? ` Note: ${result.warnings.join(" ")}`
            : ""),
      };
    },
  });
}
