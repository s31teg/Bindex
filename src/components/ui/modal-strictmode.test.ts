import { createElement, StrictMode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BottomSheet } from "./bottom-sheet";
import { Dialog } from "./dialog";
import { createModalController, type DialogLike } from "./modal-logic";

/**
 * A native <dialog> as far as the shell cares: `showModal()` and `close()`
 * change `open` at once, and `close()` queues its `close` event for later,
 * exactly as browsers do. `flush()` delivers the queued events.
 */
function fakeDialog(onCloseEvent: () => void) {
  const queue: Array<() => void> = [];
  const dialog: DialogLike & { showModalCalls: number } = {
    open: false,
    showModalCalls: 0,
    showModal() {
      if (dialog.open) throw new Error("InvalidStateError");
      dialog.open = true;
      dialog.showModalCalls += 1;
    },
    close() {
      if (!dialog.open) return;
      dialog.open = false;
      queue.push(onCloseEvent);
    },
  };
  return {
    dialog,
    flush() {
      for (const event of queue.splice(0)) event();
    },
  };
}

/*
 * The repository has no DOM environment, so these cannot mount the components
 * with react-dom/client. They drive the shell's lifecycle controller (the code
 * ModalShell's two effects call) through the sequence StrictMode produces on
 * mount, against a dialog that fires `close` late as a browser does. The same
 * case was also checked in Chrome against the dev server, where the bug showed.
 */

/**
 * What ModalShell does for Dialog and BottomSheet, with React's effects in the
 * order StrictMode runs them in development: effects, cleanups, effects again.
 */
function mountInStrictMode(open: boolean) {
  const calls = { onClose: 0, focusTitle: 0 };
  const controller = createModalController();
  const fake = fakeDialog(() => {
    if (controller.handleClose(open)) calls.onClose += 1;
  });
  const env = {
    activeElement: () => null,
    focusTitle: () => {
      calls.focusTitle += 1;
    },
  };
  const mount = () => controller.sync(fake.dialog, open, env);
  const cleanup = () => controller.dispose(fake.dialog);
  mount();
  cleanup();
  mount();
  return { ...fake, controller, calls, env };
}

describe.each([
  ["Dialog", Dialog],
  ["BottomSheet", BottomSheet],
] as const)("%s mounted already open inside StrictMode", (_name, Component) => {
  it("is built on the shell whose lifecycle is tested below", () => {
    const html = renderToStaticMarkup(
      createElement(
        StrictMode,
        null,
        createElement(Component, {
          open: true,
          onClose: () => {},
          title: "Mounted open",
        }),
      ),
    );
    expect(html).toMatch(/^<dialog/);
    expect(html).toContain("Mounted open");
  });

  it("is still open after the queued close event, and onClose was not called", () => {
    const { dialog, flush, calls } = mountInStrictMode(true);
    expect(dialog.open).toBe(true);
    flush();
    expect(dialog.open).toBe(true);
    expect(calls.onClose).toBe(0);
  });

  it("still tells the owner when the user then dismisses it (Escape)", () => {
    const { dialog, flush, calls, controller } = mountInStrictMode(true);
    flush();
    // Escape: the browser closes the dialog and fires `close`.
    dialog.close();
    flush();
    expect(dialog.open).toBe(false);
    expect(calls.onClose).toBe(1);
    expect(controller.handleClose(true)).toBe(true);
  });

  it("does not tell the owner of a close it asked for itself", () => {
    const calls = { onClose: 0 };
    const controller = createModalController();
    let open = true;
    const fake = fakeDialog(() => {
      if (controller.handleClose(open)) calls.onClose += 1;
    });
    const env = { activeElement: () => null, focusTitle: () => {} };
    controller.sync(fake.dialog, true, env);
    open = false;
    controller.sync(fake.dialog, false, env);
    fake.flush();
    expect(fake.dialog.open).toBe(false);
    expect(calls.onClose).toBe(0);
  });
});

describe("a shell mounted closed", () => {
  it("stays closed through StrictMode's double effects", () => {
    const { dialog, flush, calls } = mountInStrictMode(false);
    flush();
    expect(dialog.open).toBe(false);
    expect(calls.onClose).toBe(0);
  });

  it("unmounting while open closes the dialog so the page is not left inert", () => {
    const controller = createModalController();
    const fake = fakeDialog(() => {});
    controller.sync(fake.dialog, true, {
      activeElement: () => null,
      focusTitle: () => {},
    });
    controller.dispose(fake.dialog);
    expect(fake.dialog.open).toBe(false);
  });
});
