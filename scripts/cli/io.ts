/**
 * What a command needs from the terminal, so the commands can run as plain
 * functions in tests. Nothing here touches the database.
 */

export type CliIo = {
  /** Normal output (stdout). */
  out(text: string): void;
  /** Errors and prompts (stderr). */
  err(text: string): void;
  /**
   * A secret, read from standard input and never from an argument. Piped
   * input is read to its end and one trailing newline is dropped. On a
   * terminal the typed characters are not echoed. With `confirm` a terminal
   * asks twice and the two must match.
   */
  readSecret(prompt: string, options?: { confirm?: boolean }): Promise<string>;
};

/** Raised for a command line that cannot be understood; the usage text follows it. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

/** The slice of a Node readable stream that readSecret uses. */
export type SecretInput = AsyncIterable<Buffer | string> & {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => unknown;
  setEncoding?: (encoding: BufferEncoding) => unknown;
  resume?: () => unknown;
  pause?: () => unknown;
  on?: (event: "data", listener: (chunk: string) => void) => unknown;
  off?: (event: "data", listener: (chunk: string) => void) => unknown;
};

async function readPiped(input: SecretInput): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  // `echo secret | ...` ends in a newline that is not part of the secret.
  return text.replace(/\r?\n$/, "");
}

function readHidden(
  input: SecretInput,
  write: (text: string) => void,
  prompt: string,
): Promise<string> {
  const { setRawMode, on, off } = input;
  if (!setRawMode || !on || !off) {
    return Promise.reject(new Error("This terminal cannot hide typed input"));
  }
  return new Promise((resolve, reject) => {
    let value = "";
    write(prompt);
    const finish = (settle: () => void) => {
      off.call(input, "data", onData);
      setRawMode.call(input, false);
      input.pause?.();
      write("\n");
      settle();
    };
    function onData(chunk: string) {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          finish(() => resolve(value));
          return;
        }
        if (char === "\u0003") {
          finish(() => reject(new Error("Cancelled")));
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }
    }
    setRawMode.call(input, true);
    input.setEncoding?.("utf8");
    input.resume?.();
    on.call(input, "data", onData);
  });
}

/** Reads a secret as described on CliIo.readSecret. */
export async function readSecret(
  input: SecretInput,
  write: (text: string) => void,
  prompt: string,
  options: { confirm?: boolean } = {},
): Promise<string> {
  if (!input.isTTY) return readPiped(input);
  const first = await readHidden(input, write, prompt);
  if (options.confirm) {
    const again = await readHidden(input, write, "Type it again: ");
    if (again !== first) throw new Error("The two entries do not match");
  }
  return first;
}
