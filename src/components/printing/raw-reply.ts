/** Replies carry control characters (STX, ETX): show them as visible marks. */
export function visibleReply(reply: string): string {
  let out = "";
  for (const char of reply) {
    const code = char.charCodeAt(0);
    if (code === 2) out += "<STX>";
    else if (code === 3) out += "<ETX>";
    else if (code === 10 || code === 13 || code === 9 || code >= 32)
      out += char;
    else out += "·";
  }
  return out;
}
