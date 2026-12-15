import { expect } from "remix/assert";
import { describe, it, type TestContext } from "remix/test";

import { lockScroll } from "./scroll-lock.ts";

describe("lockScroll", () => {
  it("locks document scrolling until every distinct lock is released", (t) => {
    let { documentElement, previousOverflow, previousScrollbarGutter } =
      preserveScrollStyles(t);
    let unlocks: Array<() => void> = [];
    t.after(() => {
      for (let unlock of unlocks.splice(0).reverse()) unlock();
    });

    let unlockFirst = lockScroll();
    unlocks.push(unlockFirst);
    let unlockSecond = lockScroll();
    unlocks.push(unlockSecond);

    expect(documentElement.style.overflow).toBe("hidden");

    // Releasing the same lock twice must not decrement another holder's count.
    unlockSecond();
    unlockSecond();
    unlocks.pop();
    expect(documentElement.style.overflow).toBe("hidden");

    unlockFirst();
    unlocks.pop();
    expect(documentElement.style.overflow).toBe(previousOverflow);
    expect(documentElement.style.scrollbarGutter).toBe(previousScrollbarGutter);
  });

  it("restores the page scroll position when unlocked", (t) => {
    preserveScrollStyles(t);
    let previousScrollX = window.scrollX;
    let previousScrollY = window.scrollY;
    let spacer = document.createElement("div");
    let unlock = () => {};

    spacer.style.height = "3000px";
    document.body.append(spacer);
    t.after(() => {
      unlock();
      spacer.remove();
      window.scrollTo(previousScrollX, previousScrollY);
    });

    window.scrollTo(0, 120);
    expect(window.scrollY).toBe(120);

    unlock = lockScroll();
    window.scrollTo(0, 240);
    expect(window.scrollY).toBe(240);

    unlock();
    unlock = () => {};

    expect(window.scrollY).toBe(120);
  });
});

function preserveScrollStyles(t: TestContext) {
  let documentElement = document.documentElement;
  let previousOverflow = documentElement.style.overflow;
  let previousScrollbarGutter = documentElement.style.scrollbarGutter;

  t.after(() => {
    documentElement.style.overflow = previousOverflow;
    documentElement.style.scrollbarGutter = previousScrollbarGutter;
  });

  return { documentElement, previousOverflow, previousScrollbarGutter };
}
