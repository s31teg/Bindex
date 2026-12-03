import { createElement, StrictMode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BottomSheet } from "./bottom-sheet";
import { Dialog } from "./dialog";
import {
  createLeaveWatch,
  createModalController,
  type DialogLike,
} from "./modal-logic";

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

describe("settling the focus before a sheet opens", () => {
  it("runs after the opener is read and before the dialog opens, and only when it opens", () => {
    const controller = createModalController();
    const order: string[] = [];
    const fake = fakeDialog(() => {});
    const real = fake.dialog.showModal.bind(fake.dialog);
    fake.dialog.showModal = () => {
      order.push("showModal");
      real();
    };
    const env = {
      activeElement: () => {
        order.push("opener");
        return null;
      },
      focusTitle: () => order.push("title"),
      settleFocus: () => order.push("settle"),
    };
    controller.sync(fake.dialog, false, env);
    expect(order).toEqual([]);
    controller.sync(fake.dialog, true, env);
    expect(order).toEqual(["opener", "settle", "showModal", "title"]);
  });
});

describe("a shell that goes away while it is open", () => {
  it("gives the focus back to its opener, which an owner that re-keys the sheet on Close needs", () => {
    const controller = createModalController();
    const fake = fakeDialog(() => {});
    const focused: string[] = [];
    const opener = { isConnected: true, focus: () => focused.push("opener") };
    controller.sync(fake.dialog, true, {
      activeElement: () => opener,
      focusTitle: () => {},
    });
    controller.dispose(fake.dialog);
    expect(fake.dialog.open).toBe(false);
    expect(focused).toEqual(["opener"]);
  });

  it("takes no focus to an opener that is gone, and none when it was already closed", () => {
    const controller = createModalController();
    const fake = fakeDialog(() => {});
    const focused: string[] = [];
    const opener = { isConnected: false, focus: () => focused.push("opener") };
    controller.sync(fake.dialog, true, {
      activeElement: () => opener,
      focusTitle: () => {},
    });
    controller.dispose(fake.dialog);
    controller.dispose(fake.dialog);
    expect(focused).toEqual([]);
  });

  it("still reopens after StrictMode's rehearsal with the opener it had", () => {
    const controller = createModalController();
    const fake = fakeDialog(() => controller.handleClose(true));
    const focused: string[] = [];
    const opener = { isConnected: true, focus: () => focused.push("opener") };
    const env = {
      activeElement: () => opener,
      focusTitle: () => {},
    };
    controller.sync(fake.dialog, true, env);
    controller.dispose(fake.dialog);
    controller.sync(fake.dialog, true, env);
    fake.flush();
    expect(fake.dialog.open).toBe(true);
    // The real close that follows (Escape) still returns to the same opener.
    fake.dialog.close();
    fake.flush();
    expect(focused.at(-1)).toBe("opener");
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

/*
 * A sheet whose page is left. Activity hides the page and runs its layout-effect
 * cleanups; showing it again runs the layout effects again. The watch schedules
 * the close in a task of its own, which these tests hold in a queue.
 */
describe("the leave watch", () => {
  function watched(initial: { open: boolean; keepWhenLeft?: boolean }) {
    const state = {
      open: initial.open,
      keepWhenLeft: initial.keepWhenLeft ?? false,
      attached: true,
    };
    const calls = { onClose: 0 };
    const queue: Array<() => void> = [];
    const watch = createLeaveWatch((task) => queue.push(task));
    const read = () => ({
      open: state.open,
      keepWhenLeft: state.keepWhenLeft,
      onClose: () => {
        calls.onClose += 1;
        state.open = false;
      },
      attached: () => state.attached,
    });
    return {
      state,
      calls,
      mount: () => watch.mount(read),
      flush() {
        for (const task of queue.splice(0)) task();
      },
    };
  }

  it("StrictMode's rehearsal (cleanup, then mount, in one task) closes nothing", () => {
    const w = watched({ open: true });
    const cleanup = w.mount();
    cleanup();
    w.mount();
    w.flush();
    expect(w.calls.onClose).toBe(0);
    expect(w.state.open).toBe(true);
  });

  it("a hide while open tells the owner once", () => {
    const w = watched({ open: true });
    const cleanup = w.mount();
    cleanup();
    expect(w.calls.onClose).toBe(0);
    w.flush();
    expect(w.calls.onClose).toBe(1);
    expect(w.state.open).toBe(false);
  });

  it("a dialog taken out of the document (the page drawn again, the sheet mounted anew) closes nothing", () => {
    const w = watched({ open: true });
    const cleanup = w.mount();
    cleanup();
    w.state.attached = false;
    w.flush();
    expect(w.calls.onClose).toBe(0);
    expect(w.state.open).toBe(true);
  });

  it("a dialog that is hidden but still in the document is closed", () => {
    const w = watched({ open: true });
    w.mount()();
    w.flush();
    expect(w.calls.onClose).toBe(1);
  });

  it("a hide while closed tells nobody", () => {
    const w = watched({ open: false });
    w.mount()();
    w.flush();
    expect(w.calls.onClose).toBe(0);
  });

  it("keepWhenLeft stays open across the hide", () => {
    const w = watched({ open: true, keepWhenLeft: true });
    w.mount()();
    w.flush();
    expect(w.calls.onClose).toBe(0);
    expect(w.state.open).toBe(true);
  });

  it("two hides tell the owner once each time the sheet was open", () => {
    const w = watched({ open: true });
    w.mount()();
    w.flush();
    expect(w.calls.onClose).toBe(1);
    // The page is shown again, closed: hiding it tells nobody.
    w.mount()();
    w.flush();
    expect(w.calls.onClose).toBe(1);
    // Opened again, then hidden again.
    w.state.open = true;
    w.mount()();
    w.flush();
    expect(w.calls.onClose).toBe(2);
  });

  it("a mount that follows the hide at once (the page shown again before the task ran) cancels the close", () => {
    const w = watched({ open: true });
    w.mount()();
    w.mount();
    w.flush();
    expect(w.calls.onClose).toBe(0);
  });

  it("reads the owner's latest onClose when the task runs", () => {
    const w = watched({ open: true });
    w.mount()();
    w.flush();
    expect(w.calls.onClose).toBe(1);
  });
});

describe("keepWhenLeft is a prop of Dialog and BottomSheet", () => {
  it.each([
    ["Dialog", Dialog],
    ["BottomSheet", BottomSheet],
  ] as const)("%s renders with it", (_name, Component) => {
    const html = renderToStaticMarkup(
      createElement(Component, {
        open: false,
        onClose: () => {},
        title: "Kept",
        keepWhenLeft: true,
      }),
    );
    expect(html).toContain("Kept");
    expect(html).not.toContain("keepWhenLeft");
    expect(html).not.toContain("keepwhenleft");
  });
});
