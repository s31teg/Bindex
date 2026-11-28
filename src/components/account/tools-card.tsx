import { Card } from "@/components/ui";

export type ToolRow = {
  name: string;
  access: "read" | "write" | "print";
  description: string;
};

const ACCESS_WORD = { read: "Read", write: "Write", print: "Print" } as const;

/** READ, WRITE or PRINT (the token scope a tool needs), in words, neutral fill: the word carries the meaning. */
function AccessTag({ access }: { access: ToolRow["access"] }) {
  return (
    <span className="type-chip inline-flex h-6 flex-none items-center rounded-sm bg-surface-2 px-2 text-ink">
      {ACCESS_WORD[access]}
    </span>
  );
}

/** "Tools Claude can use": every tool with a read or write tag and one line. */
export function ToolsCard({ tools }: { tools: readonly ToolRow[] }) {
  return (
    <Card eyebrow="Tools Claude can use">
      <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
        {tools.map((tool) => (
          <li
            key={tool.name}
            className="m-0 flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0"
          >
            <span className="flex min-w-0 flex-col">
              <span className="type-code break-words text-ink">
                {tool.name}
              </span>
              <span className="type-caption text-muted">
                {tool.description}
              </span>
            </span>
            <AccessTag access={tool.access} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
