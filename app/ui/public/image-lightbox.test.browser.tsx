import { expect } from "remix/assert";
import { describe, it } from "remix/test";
import { render } from "remix/component/test";

import { ImageLightbox } from "./image-lightbox.tsx";

describe("ImageLightbox", () => {
  it("opens from the keyboard, traps page scroll, and restores focus on Escape", async (t) => {
    let root = document.documentElement;
    let previousOverflow = root.style.overflow;
    let previousScrollbarGutter = root.style.scrollbarGutter;
    t.after(() => {
      root.style.overflow = previousOverflow;
      root.style.scrollbarGutter = previousScrollbarGutter;
    });

    let result = render(
      <div>
        <article class="md-prose">
          <img
            src="/favicon.svg"
            data-full-src="/full-remix-logo.svg"
            alt="Remix logo"
          />
          <a href="#linked">
            <img src="/favicon.svg" alt="Linked image" />
          </a>
        </article>
        <ImageLightbox />
      </div>,
    );
    t.after(result.cleanup);
    await result.act(() => {});

    let trigger = result.container.querySelector<HTMLImageElement>(
      '.md-prose img[alt="Remix logo"]',
    )!;
    let linkedImage = result.container.querySelector<HTMLImageElement>(
      '.md-prose a img[alt="Linked image"]',
    )!;
    let dialog =
      result.container.querySelector<HTMLDivElement>('[role="dialog"]')!;

    expect(trigger.getAttribute("role")).toBe("button");
    expect(trigger.tabIndex).toBe(0);
    expect(trigger.getAttribute("aria-label")).toBe(
      "Open image in lightbox: Remix logo",
    );
    expect(linkedImage.getAttribute("role")).toBeNull();

    // Linked images defer to their wrapping link instead of opening the lightbox.
    let linkClick = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    await result.act(() => linkedImage.dispatchEvent(linkClick));
    expect(dialog.hidden).toBe(true);
    expect(linkClick.defaultPrevented).toBe(false);

    trigger.focus();
    await result.act(() => {
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Enter",
        }),
      );
    });

    let preview = dialog.querySelector("img")!;
    let close = dialog.querySelector<HTMLButtonElement>(
      '[aria-label="Close image preview"]',
    )!;
    expect(dialog.hidden).toBe(false);
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(preview.getAttribute("src")).toBe("/full-remix-logo.svg");
    expect(preview.alt).toBe("Remix logo");
    expect(document.activeElement).toBe(close);
    expect(root.style.overflow).toBe("hidden");

    // Clicking the preview image keeps the lightbox open; Escape closes and restores focus.
    await result.act(() => preview.click());
    expect(dialog.hidden).toBe(false);

    await result.act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Escape",
        }),
      );
    });

    expect(dialog.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    expect(root.style.overflow).toBe(previousOverflow);
    expect(root.style.scrollbarGutter).toBe(previousScrollbarGutter);

    // Reopen via click and dismiss via backdrop click.
    await result.act(() => trigger.click());
    expect(dialog.hidden).toBe(false);
    await result.act(() => dialog.click());
    expect(dialog.hidden).toBe(true);
    expect(root.style.overflow).toBe(previousOverflow);
  });
});
