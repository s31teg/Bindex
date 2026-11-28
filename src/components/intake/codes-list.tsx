import { type DecodedCode, describeCode } from "./snapshot";

/**
 * Barcodes and QR codes the server decoded from the photos, in words, so the
 * owner sees what was found even when nothing else could be read.
 */
export function CodesList({ codes }: { codes: readonly DecodedCode[] }) {
  if (codes.length === 0) return null;
  return (
    <ul
      aria-label="Codes found in the photos"
      className="type-small m-0 flex list-none flex-col gap-1 p-0 text-ink"
    >
      {codes.map((code) => (
        <li key={`${code.format}:${code.text}`}>
          Found a {describeCode(code)}:{" "}
          <code className="type-code break-all text-muted">{code.text}</code>
        </li>
      ))}
    </ul>
  );
}
