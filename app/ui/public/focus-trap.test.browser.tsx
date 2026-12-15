import { expect } from "remix/assert";
import { render } from "remix/component/test";
import { describe, it } from "remix/test";
import { focusTrap } from "./focus-trap.ts";

describe("focusTrap", () => {
  it("keeps keyboard focus inside the mixed element", (t) => {
    let result = render(<FocusTrapTest />);
    t.after(result.cleanup);

    let first = result.$("#first")!;
    let last = result.$("#last")!;
    let after = result.$("#after")!;

    // Focusing an element outside the trap immediately pulls focus back in.
    after.focus();
    expect(document.activeElement).toBe(first);

    // Tabbing when focus is outside the trap (e.g. on document.body) enters at the matching boundary.
    first.blur();
    expect(document.activeElement).toBe(document.body);
    dispatchTab({ shiftKey: false });
    expect(document.activeElement).toBe(first);

    first.blur();
    expect(document.activeElement).toBe(document.body);
    dispatchTab({ shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Tabbing past the first or last focusable element wraps around.
    first.focus();
    dispatchTab({ shiftKey: true });
    expect(document.activeElement).toBe(last);

    last.focus();
    dispatchTab({ shiftKey: false });
    expect(document.activeElement).toBe(first);
  });

  it("takes focus back when an iframe outside the trap focuses itself", async (t) => {
    let result = render(<FocusTrapTest />);
    t.after(result.cleanup);

    let first = result.$("#first")!;
    let iframe = document.createElement("iframe");
    iframe.srcdoc = "<button>Play</button>";
    let loaded = new Promise((resolve) =>
      iframe.addEventListener("load", resolve, { once: true }),
    );
    document.body.append(iframe);
    t.after(() => iframe.remove());
    await loaded;

    let timers = t.useFakeTimers();
    let blurred = new Promise<void>((resolve) => {
      window.addEventListener("blur", () => resolve(), { once: true });
    });

    first.focus();
    iframe.contentDocument!.querySelector("button")!.focus();
    await blurred;
    expect(document.activeElement).toBe(iframe);

    timers.advance(0);
    expect(document.activeElement).toBe(first);
  });
});

function FocusTrapTest() {
  return () => (
    <div>
      <button id="before">Before</button>
      <section id="trap" tabIndex={-1} mix={focusTrap()}>
        <button id="first">First</button>
        <button id="middle">Middle</button>
        <button id="last">Last</button>
      </section>
      <button id="after">After</button>
    </div>
  );
}

function dispatchTab(init: { shiftKey: boolean }) {
  document.dispatchEvent(
    new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "Tab",
      shiftKey: init.shiftKey,
    }),
  );
}
