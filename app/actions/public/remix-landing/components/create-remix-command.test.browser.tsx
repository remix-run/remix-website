import { expect } from "remix/assert";
import { describe, it } from "remix/test";
import { render } from "remix/component/test";

import { CreateRemixCommand } from "./create-remix-command.tsx";
import { landingContent } from "../landing-content.ts";

describe("CreateRemixCommand", () => {
  it("switches package runners, copies the selected command, and resets feedback", async (t) => {
    let timers = t.useFakeTimers();
    let writeText = t.mock.method(navigator.clipboard, "writeText", () =>
      Promise.resolve(),
    );

    let previousScrollX = window.scrollX;
    let previousScrollY = window.scrollY;
    let result = render(
      <div style={{ minHeight: "1600px", paddingTop: "420px" }}>
        <CreateRemixCommand />
      </div>,
    );
    t.after(() => {
      result.cleanup();
      window.scrollTo(previousScrollX, previousScrollY);
    });
    window.scrollTo(0, 0);

    let runnerButton = getRunnerButton(result.container);
    let scrollYBeforeOpen = window.scrollY;
    await result.act(() => runnerButton.click());
    expect(window.scrollY).toBe(scrollYBeforeOpen);

    let expectedCommand = `pnpm dlx remix new ${landingContent.projectDirectory}`;
    await chooseRunner(result, "pnpm");
    expect(result.container.querySelector("code")?.textContent).toBe(
      expectedCommand,
    );

    let copyButton = getCopyButton(result.container);
    let status = result.container.querySelector('[role="status"]')!;
    await result.act(() => copyButton.click());
    expect(writeText).toHaveBeenCalledWith(expectedCommand);
    expect(copyButton.dataset.copyStatus).toBe("copied");
    expect(status.textContent).toBe("Create command copied");

    await result.act(() => timers.advance(1800));
    expect(copyButton.dataset.copyStatus).toBe("idle");
    expect(status.textContent).toBe("");
  });

  it("ignores copy feedback after the selected runner changes", async (t) => {
    let resolveWrite!: () => void;
    let writeFinished = new Promise<void>((resolve) => {
      resolveWrite = resolve;
    });
    let writeText = t.mock.method(
      navigator.clipboard,
      "writeText",
      () => writeFinished,
    );

    let result = render(<CreateRemixCommand />);
    t.after(result.cleanup);

    let copyButton = getCopyButton(result.container);
    await result.act(() => copyButton.click());
    expect(writeText).toHaveBeenCalledWith(
      `npx remix new ${landingContent.projectDirectory}`,
    );

    await result.act(() => getRunnerButton(result.container).click());
    await chooseRunner(result, "pnpm");
    await result.act(async () => {
      resolveWrite();
      await writeFinished;
    });

    expect(result.container.querySelector("code")?.textContent).toBe(
      `pnpm dlx remix new ${landingContent.projectDirectory}`,
    );
    expect(copyButton.dataset.copyStatus).toBe("idle");
    expect(result.container.querySelector('[role="status"]')?.textContent).toBe(
      "",
    );
  });

  it("announces when the clipboard rejects the copy", async (t) => {
    t.mock.method(navigator.clipboard, "writeText", () =>
      Promise.reject(new Error("Permission denied")),
    );

    let result = render(<CreateRemixCommand />);
    t.after(result.cleanup);

    let copyButton = getCopyButton(result.container);
    await result.act(() => copyButton.click());

    expect(copyButton.dataset.copyStatus).toBe("error");
    expect(result.container.querySelector('[role="status"]')?.textContent).toBe(
      "Unable to copy the create command",
    );
  });
});

type RenderResult = ReturnType<typeof render>;

function getRunnerButton(container: HTMLElement) {
  return container.querySelector<HTMLButtonElement>(
    'button[aria-label="Choose a package runner"]',
  )!;
}

function getCopyButton(container: HTMLElement) {
  return container.querySelector<HTMLButtonElement>(
    'button[aria-label="Copy create command"]',
  )!;
}

/** Clicks an option in the open menu and waits for the select to commit it. */
async function chooseRunner(result: RenderResult, label: string) {
  let option = Array.from(
    document.querySelectorAll<HTMLElement>('[role="option"]'),
  ).find((option) => option.textContent?.trim() === label)!;
  let selected = new Promise<void>((resolve) => {
    getRunnerButton(result.container).addEventListener(
      "rmx:select-change",
      () => resolve(),
      { once: true },
    );
  });
  await result.act(async () => {
    option.click();
    await selected;
  });
}
