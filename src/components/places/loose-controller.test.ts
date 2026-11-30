import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RetryableError } from "@/components/intake/retry";
import {
  createLooseController,
  type LooseControllerDeps,
  READING_POLL_LIMIT_MS,
  READING_POLL_MS,
  startReadingPoll,
  uploadFailureOf,
} from "./loose-controller";
import type { Transient } from "./loose-model";

const READ_PATH = "/api/v1/locations/B4K9QX/loose-contents/read";

const answer = {
  locationId: "11111111-1111-4111-8111-111111111111",
  lines: ["USB sticks"],
  rev: 2,
  suggestion: {
    names: ["Power bank", "SD card"],
    note: null,
    photoId: "22222222-2222-4222-8222-222222222222",
    at: "2026-11-03T10:20:00.000Z",
  },
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function setup(overrides: Partial<LooseControllerDeps> = {}) {
  const fetchMock = vi.fn(async (..._args: Parameters<typeof fetch>) =>
    json(200, answer),
  );
  const upload = vi.fn(
    async (
      _options: Parameters<LooseControllerDeps["upload"]>[0],
    ): Promise<unknown> => ({ id: "photo" }),
  );
  const deps = {
    placeId: "11111111-1111-4111-8111-111111111111",
    placeRef: "B4K9QX",
    placeName: "Bin 4",
    reduce: vi.fn(async (file: File) => file),
    upload,
    fetch: fetchMock as unknown as typeof fetch,
    makePreview: vi.fn(async () => "data:image/jpeg;base64,AAAA"),
    onUploaded: vi.fn(),
    onRead: vi.fn(),
    onCredit: vi.fn(),
    onLost: vi.fn(),
    settleMs: 50,
    ...overrides,
  } satisfies LooseControllerDeps;
  const controller = createLooseController(deps);
  return { controller, deps, fetchMock, upload };
}

const photo = new File(["x"], "bin.jpg", { type: "image/jpeg" });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("a reading is never automatic", () => {
  it("making the card, subscribing and looking at it make no request", () => {
    const { controller, fetchMock } = setup();
    controller.subscribe(() => {});
    controller.get();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an upload that finishes, and the refresh after it, make no request to the read route", async () => {
    const { controller, deps, fetchMock, upload } = setup();
    await controller.upload(photo, false);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(deps.onUploaded).toHaveBeenCalledWith({ replaced: false });
    // The page's data arrives and the card draws it again.
    controller.finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a retake (an upload that replaces the photo) makes no request either", async () => {
    const { controller, deps, fetchMock } = setup();
    await controller.upload(photo, true);
    expect(deps.onUploaded).toHaveBeenCalledWith({ replaced: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a failed upload, a retry, Cancel and a credit refresh make no request", async () => {
    const { controller, fetchMock, upload } = setup();
    upload.mockRejectedValueOnce(new RetryableError("down", true));
    await controller.upload(photo, false);
    await controller.retry();
    controller.clear();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("only a call to read() asks the server, once, with POST and no body, by the place's code", async () => {
    const { controller, fetchMock } = setup();
    await controller.read();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(READ_PATH);
    expect(init).toMatchObject({ method: "POST" });
    expect(init).not.toHaveProperty("body");
  });

  it("a second press while a reading is on its way asks nothing more", async () => {
    let finish: (response: Response) => void = () => {};
    const slow = vi.fn(
      () => new Promise<Response>((resolve) => (finish = resolve)),
    );
    const { controller } = setup({ fetch: slow as unknown as typeof fetch });
    const first = controller.read();
    await controller.read();
    expect(controller.get()).toEqual({ kind: "reading" });
    finish(json(200, answer));
    await first;
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it("the read route's address is in the controller and in no server action, page or MCP file", () => {
    const here = (file: string) =>
      readFileSync(new URL(file, import.meta.url), "utf8");
    const code = (text: string) =>
      text
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
        .join("\n");
    const controller = code(here("./loose-controller.ts"));
    expect(controller.match(/loose-contents\/read/g)).toHaveLength(1);
    // Only read() reaches the function that names it.
    expect(controller.match(/\bask\(\)/g)).toHaveLength(2); // its definition and read()
    // The card calls read() from its button handler and from nowhere else.
    const card = code(here("./loose-contents-card.tsx"));
    expect(card.match(/controller\.read\(\)/g)).toHaveLength(1);
    expect(card).not.toContain("loose-contents/read");
    expect(card).toMatch(
      /case "read":\s*case "read-again":\s*void controller\.read\(\);/,
    );
  });
});

describe("reading", () => {
  it("passes the answer to the card, which opens the checklist with it", async () => {
    const { controller, deps } = setup();
    await controller.read();
    expect(deps.onRead).toHaveBeenCalledWith(answer);
    expect(controller.get()).toEqual({ kind: "idle" });
  });

  it("is 'reading' while the request is out", async () => {
    let finish: (response: Response) => void = () => {};
    const { controller } = setup({
      fetch: vi.fn(
        () => new Promise<Response>((resolve) => (finish = resolve)),
      ) as unknown as typeof fetch,
    });
    const seen: string[] = [];
    controller.subscribe(() => seen.push(controller.get().kind));
    const done = controller.read();
    expect(controller.get().kind).toBe("reading");
    finish(json(200, answer));
    await done;
    expect(seen).toEqual(["reading", "idle"]);
  });

  it("a 409 'reading' is the notice that another device is on it, not a failure", async () => {
    const { controller, deps } = setup({
      fetch: vi.fn(async () =>
        json(409, {
          error: {
            code: "conflict",
            message: "This photo is already being read.",
            details: { reason: "reading" },
          },
        }),
      ) as unknown as typeof fetch,
    });
    await controller.read();
    expect(controller.get()).toEqual({ kind: "read-elsewhere" });
    expect(deps.onRead).not.toHaveBeenCalled();
  });

  it("a 503 shows the server's own sentence and offers Read again", async () => {
    const message =
      'Anthropic refused the request. It said: "Your credit balance is too low to access the Anthropic API." Press Read again, or type the list.';
    const { controller, deps } = setup({
      fetch: vi.fn(async () =>
        json(503, {
          error: {
            code: "unavailable",
            message,
            details: { reason: "api", credit: true },
          },
        }),
      ) as unknown as typeof fetch,
    });
    await controller.read();
    expect(controller.get()).toEqual({
      kind: "read-failed",
      failure: { message, credit: true, refusal: false },
    });
    // The page's data is refreshed so the server's `vision` says "no-credit".
    expect(deps.onCredit).toHaveBeenCalledTimes(1);
  });

  it("a refusal of the photo is marked, so Read again is not offered", async () => {
    const { controller, deps } = setup({
      fetch: vi.fn(async () =>
        json(503, {
          error: {
            code: "unavailable",
            message:
              "The vision model declined to read this photo (x). Type the list.",
            details: { reason: "refusal" },
          },
        }),
      ) as unknown as typeof fetch,
    });
    await controller.read();
    const state = controller.get();
    expect(state.kind === "read-failed" && state.failure.refusal).toBe(true);
    expect(deps.onCredit).not.toHaveBeenCalled();
  });

  it("no photo (400) shows the server's sentence", async () => {
    const { controller } = setup({
      fetch: vi.fn(async () =>
        json(400, {
          error: {
            code: "validation_error",
            message: "Take a photo of Bin 4 first.",
          },
        }),
      ) as unknown as typeof fetch,
    });
    await controller.read();
    const state = controller.get();
    expect(state.kind === "read-failed" && state.failure.message).toBe(
      "Take a photo of Bin 4 first.",
    );
  });

  it("a lost answer is worded with the contract's sentence, refreshes the page's data once and asks nothing more", async () => {
    const { controller, deps, fetchMock } = setup({
      fetch: vi.fn(async () => {
        throw new TypeError("network");
      }) as unknown as typeof fetch,
    });
    await controller.read();
    const state = controller.get();
    expect(state.kind).toBe("read-failed");
    expect(state.kind === "read-failed" && state.failure.message).toBe(
      "Reading the photo failed. Try again, or type the list.",
    );
    // The server may have read the photo all the same: look at what it holds.
    expect(deps.onLost).toHaveBeenCalledTimes(1);
    expect(deps.onCredit).not.toHaveBeenCalled();
    // And nothing presses Read again for the owner.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a reply that is not a JSON object is no answer either: no crash, the data is refreshed", async () => {
    for (const reply of [
      () => new Response("<html>bad gateway</html>", { status: 502 }),
      () => new Response("", { status: 200 }),
      () => new Response("null", { status: 200 }),
    ]) {
      const { controller, deps } = setup({
        fetch: vi.fn(async () => reply()) as unknown as typeof fetch,
      });
      await controller.read();
      expect(controller.get().kind).toBe("read-failed");
      expect(deps.onRead).not.toHaveBeenCalled();
      expect(deps.onLost).toHaveBeenCalledTimes(1);
    }
  });

  it("a worded failure from the server is not a lost answer", async () => {
    const { controller, deps } = setup({
      fetch: vi.fn(async () =>
        json(503, { error: { message: "down" } }),
      ) as unknown as typeof fetch,
    });
    await controller.read();
    expect(deps.onLost).not.toHaveBeenCalled();
  });

  it("Read again after a failure asks again", async () => {
    const { controller, fetchMock } = setup();
    fetchMock.mockResolvedValueOnce(json(503, { error: { message: "down" } }));
    await controller.read();
    expect(controller.get().kind).toBe("read-failed");
    await controller.read();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(controller.get().kind).toBe("idle");
  });
});

describe("uploading a place's photo", () => {
  it("shows the chosen file at once, prepares it, then uploads the prepared file to the place", async () => {
    const reduced = new File(["y"], "small.jpg", { type: "image/jpeg" });
    const { controller, deps, upload } = setup({
      reduce: vi.fn(async () => reduced),
    });
    const seen: Transient[] = [];
    controller.subscribe(() => seen.push(controller.get()));
    await controller.upload(photo, false);
    expect(deps.makePreview).toHaveBeenCalledWith(photo);
    // The state is "preparing" at once; the small picture joins it when it is made.
    expect(seen[0]).toMatchObject({ kind: "uploading", stage: "preparing" });
    expect(
      seen.some(
        (state) =>
          state.kind === "uploading" &&
          state.preview === "data:image/jpeg;base64,AAAA",
      ),
    ).toBe(true);
    expect(upload.mock.calls[0]?.[0]).toMatchObject({
      file: reduced,
      locationId: "11111111-1111-4111-8111-111111111111",
    });
  });

  it("a photo the browser cannot draw is uploaded all the same, with no picture", async () => {
    const { controller, upload } = setup({
      makePreview: vi.fn(async () => null),
    });
    await controller.upload(photo, false);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(controller.get()).toMatchObject({
      kind: "uploading",
      preview: null,
    });
  });

  it("reports progress and a retry", async () => {
    const { controller, upload } = setup();
    upload.mockImplementationOnce(async (options) => {
      options.onProgress(0.4);
      expect(controller.get()).toMatchObject({
        stage: "uploading",
        fraction: 0.4,
      });
      options.onRetry();
      expect(controller.get()).toMatchObject({ stage: "retrying" });
    });
    await controller.upload(photo, false);
  });

  it("keeps the picture up until the page's data arrives, then lets go of it", async () => {
    const { controller } = setup();
    await controller.upload(photo, false);
    expect(controller.get()).toMatchObject({
      kind: "uploading",
      fraction: 1,
      preview: "data:image/jpeg;base64,AAAA",
    });
    controller.finish();
    expect(controller.get()).toEqual({ kind: "idle" });
  });

  it("lets go of it after a moment even if the data never comes", async () => {
    const { controller } = setup();
    await controller.upload(photo, false);
    await vi.advanceTimersByTimeAsync(60);
    expect(controller.get()).toEqual({ kind: "idle" });
  });

  it("a network failure is retryable and Try again sends the same photo", async () => {
    const { controller, upload, deps } = setup();
    upload.mockRejectedValueOnce(
      new RetryableError("The connection dropped.", true),
    );
    await controller.upload(photo, false);
    expect(controller.get()).toEqual({
      kind: "upload-failed",
      failure: {
        message:
          "The photo was not uploaded. Check the connection, then press Try again.",
        retryable: true,
        duplicate: false,
      },
    });
    await controller.retry();
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]?.[0].file).toBe(photo);
    expect(deps.onUploaded).toHaveBeenCalledTimes(1);
  });

  it("while an upload is on its way a second photo is ignored", async () => {
    let release: () => void = () => {};
    const { controller, upload } = setup();
    upload.mockImplementationOnce(
      () => new Promise<unknown>((resolve) => (release = () => resolve({}))),
    );
    const first = controller.upload(photo, false);
    await controller.upload(new File(["z"], "other.jpg"), false);
    release();
    await first;
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("Cancel after a failure goes back to rest", async () => {
    const { controller, upload } = setup();
    upload.mockRejectedValueOnce(new RetryableError("x", true));
    await controller.upload(photo, false);
    controller.clear();
    expect(controller.get()).toEqual({ kind: "idle" });
    await controller.retry();
    expect(upload).toHaveBeenCalledTimes(1);
  });
});

describe("how an upload failure is worded", () => {
  it("a picture that is another place's photo names the place to take a new photo for", () => {
    const error = new RetryableError(
      "That photo is already attached to a different location",
      false,
      { locationId: "33333333-3333-4333-8333-333333333333" },
    );
    expect(uploadFailureOf(error, "Bin 4")).toEqual({
      message:
        "That picture is already the photo of another place. Take a new photo for Bin 4.",
      retryable: false,
      duplicate: true,
    });
  });

  it("any other refusal is the server's message after 'The photo was not uploaded.'", () => {
    const error = new RetryableError(
      "That file is not a supported image",
      false,
    );
    expect(uploadFailureOf(error, "Bin 4")).toEqual({
      message:
        "The photo was not uploaded. That file is not a supported image.",
      retryable: false,
      duplicate: false,
    });
  });

  it("something that is not a RetryableError is treated as the network", () => {
    expect(uploadFailureOf(new Error("x"), "Bin 4").retryable).toBe(true);
  });
});

describe("looking again while a reading runs elsewhere", () => {
  it("refreshes every 5 seconds, only refreshes, and stops after 3 minutes", () => {
    const refresh = vi.fn();
    startReadingPoll(refresh);
    vi.advanceTimersByTime(READING_POLL_MS - 1);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(READING_POLL_LIMIT_MS);
    expect(refresh).toHaveBeenCalledTimes(
      READING_POLL_LIMIT_MS / READING_POLL_MS,
    );
    vi.advanceTimersByTime(10 * READING_POLL_LIMIT_MS);
    expect(refresh).toHaveBeenCalledTimes(
      READING_POLL_LIMIT_MS / READING_POLL_MS,
    );
  });

  it("stops at once when told to", () => {
    const refresh = vi.fn();
    const stop = startReadingPoll(refresh);
    vi.advanceTimersByTime(READING_POLL_MS);
    stop();
    vi.advanceTimersByTime(READING_POLL_LIMIT_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("never asks the read route: it holds no fetch", () => {
    const text = readFileSync(
      new URL("./loose-controller.ts", import.meta.url),
      "utf8",
    );
    const poll = text.slice(text.indexOf("export function startReadingPoll"));
    expect(poll).not.toContain("fetch");
    expect(poll).not.toContain("ask(");
  });
});
