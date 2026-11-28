import { afterEach, describe, expect, it, vi } from "vitest";
import { RetryableError } from "./retry";
import { failureOf, uploadPhoto } from "./upload";

/** A stand-in for XMLHttpRequest that answers every send with one status and body. */
function stubXhr(status: number, body: unknown) {
  const sent: string[] = [];
  class FakeXhr {
    responseType = "";
    response: unknown = null;
    status = 0;
    upload: { onprogress: unknown } = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    onabort: (() => void) | null = null;
    open(_method: string, url: string) {
      sent.push(url);
    }
    send() {
      this.status = status;
      this.response = body;
      queueMicrotask(() => this.onload?.());
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

const file = Object.assign(new Blob(["x"]), { name: "bag.jpg" });

afterEach(() => vi.unstubAllGlobals());

describe("a photo the server refuses as already attached (409)", () => {
  const message = "That photo is already attached to an item";

  it("fails once with the server's message, marked as not retryable", async () => {
    const sent = stubXhr(409, { error: { code: "conflict", message } });
    const failure = await uploadPhoto({ file, intakeId: "i1" }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(RetryableError);
    expect(failureOf(failure)).toEqual({ message, retryable: false });
    expect(sent).toHaveLength(1);
  });

  it("names the draft that holds the photo", async () => {
    stubXhr(409, {
      error: {
        code: "conflict",
        message: "That photo is already attached to a different draft",
        details: { intakeId: "draft-a", itemId: null },
      },
    });
    const failure = await uploadPhoto({ file, intakeId: "i1" }).catch(
      (error: unknown) => error,
    );
    expect(failureOf(failure)).toMatchObject({
      retryable: false,
      heldBy: "draft-a",
    });
  });

  it("names the item that holds the photo instead of its committed draft", async () => {
    stubXhr(409, {
      error: {
        code: "conflict",
        message: "That photo is already attached to an item",
        details: { intakeId: "draft-a", itemId: "item-1" },
      },
    });
    const failure = await uploadPhoto({ file, intakeId: "i1" }).catch(
      (error: unknown) => error,
    );
    const seen = failureOf(failure);
    expect(seen).toMatchObject({ retryable: false, heldByItem: "item-1" });
    expect(seen).not.toHaveProperty("heldBy");
  });

  it("a server failure (503) stays retryable", () => {
    expect(failureOf(new RetryableError("The server is busy.", true))).toEqual({
      message: "The server is busy.",
      retryable: true,
    });
  });

  it("any other error is retryable and keeps its message", () => {
    expect(failureOf(new Error("Could not read the picture."))).toEqual({
      message: "Could not read the picture.",
      retryable: true,
    });
    expect(failureOf("odd")).toEqual({
      message: "Check the connection.",
      retryable: true,
    });
  });
});
