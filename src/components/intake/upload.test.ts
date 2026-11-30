import { afterEach, describe, expect, it, vi } from "vitest";
import { RetryableError } from "./retry";
import { failureOf, uploadPhoto, uploadPlacePhoto } from "./upload";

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

/** Records the form every send carries, and answers with one status and body. */
function stubForms(status: number, body: unknown) {
  const sent: {
    url: string;
    method: string;
    fields: Record<string, string>;
  }[] = [];
  class FakeXhr {
    responseType = "";
    response: unknown = null;
    status = 0;
    upload: { onprogress: ((event: unknown) => void) | null } = {
      onprogress: null,
    };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private target = { url: "", method: "" };
    open(method: string, url: string) {
      this.target = { url, method };
    }
    send(form: FormData) {
      const fields: Record<string, string> = {};
      for (const [key, value] of form.entries()) {
        fields[key] = typeof value === "string" ? value : "(file)";
      }
      sent.push({ ...this.target, fields });
      this.status = status;
      this.response = body;
      queueMicrotask(() => this.onload?.());
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

describe("uploadPlacePhoto", () => {
  const stored = {
    id: "p1",
    url: "/media/p1/full.jpg",
    thumbUrl: "/media/p1/thumb.webp",
    width: 1,
    height: 1,
    decoded: [],
    replacedPhotoId: null,
  };

  it("posts the file, the place, kind=location and replace=true to /api/v1/photos", async () => {
    const sent = stubForms(201, stored);
    const photo = await uploadPlacePhoto({ file, locationId: "loc-1" });
    expect(photo.id).toBe("p1");
    expect(sent).toEqual([
      {
        url: "/api/v1/photos",
        method: "POST",
        fields: {
          file: "(file)",
          locationId: "loc-1",
          kind: "location",
          replace: "true",
        },
      },
    ]);
  });

  it("the intake upload is unchanged: its draft, kind=packaging and no replace", async () => {
    const sent = stubForms(201, stored);
    await uploadPhoto({ file, intakeId: "draft-1" });
    expect(sent[0]?.fields).toEqual({
      file: "(file)",
      intakeId: "draft-1",
      kind: "packaging",
    });
  });

  it("a refusal of the picture (409 on another place) is not retried and keeps the server's details", async () => {
    const sent = stubForms(409, {
      error: {
        code: "conflict",
        message: "That photo is already attached to a different location",
        details: { locationId: "loc-9" },
      },
    });
    const failure = await uploadPlacePhoto({ file, locationId: "loc-1" }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(RetryableError);
    expect((failure as RetryableError).retryable).toBe(false);
    expect((failure as RetryableError).details).toEqual({
      locationId: "loc-9",
    });
    expect(sent).toHaveLength(1);
  });

  it("reports progress from 0 and tries a server failure again", async () => {
    const sent = stubForms(503, { error: { message: "busy" } });
    const progress: number[] = [];
    const retries: number[] = [];
    vi.useFakeTimers();
    const done = uploadPlacePhoto({
      file,
      locationId: "loc-1",
      onProgress: (fraction) => progress.push(fraction),
      onRetry: (attempt) => retries.push(attempt),
    }).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10_000);
    await done;
    vi.useRealTimers();
    expect(sent).toHaveLength(3);
    expect(retries).toEqual([1, 2]);
    expect(progress[0]).toBe(0);
  });
});
