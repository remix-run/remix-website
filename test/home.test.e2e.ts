import { expect, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";
import { createTestServer } from "remix/node-fetch-server/test";
import { afterAll, beforeAll, describe, it } from "remix/test";

import { createAppRouter } from "../app/router.ts";
import { routes } from "../app/routes.ts";
import { landingContent } from "../app/actions/public/remix-landing/landing-content.ts";
import { swallowAbortErrors } from "./setup.ts";

async function fastForwardLoadingScreenFailsafe(overlay: Locator) {
  await overlay.evaluate((element) => {
    const animations = element.getAnimations();
    if (animations.length === 0) {
      throw new Error("Loading screen is missing its fail-safe animation");
    }
    for (const animation of animations) {
      const endTime = Number(animation.effect?.getComputedTiming().endTime);
      animation.currentTime = endTime + 1;
    }
  });
}

async function litPixelRatio(page: Page) {
  const viewport = page.viewportSize();
  if (!viewport) return 0;

  const width = Math.min(200, viewport.width);
  const height = Math.min(100, viewport.height);
  const screenshot = await page.screenshot({
    clip: { x: 0, y: viewport.height - height, width, height },
  });
  const { data } = await sharp(screenshot)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // This corner contains only WebGL; a cleared canvas has almost no lit pixels.
  let litPixels = 0;
  for (let i = 0; i < data.length; i += 3) {
    if (data[i] + data[i + 1] + data[i + 2] > 15) litPixels++;
  }
  return litPixels / (data.length / 3);
}

describe("Home", () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;
  let sharedServer: { baseUrl: string; close(): Promise<void> };

  beforeAll(async () => {
    server = await createTestServer(swallowAbortErrors(createAppRouter()));
    sharedServer = { baseUrl: server.baseUrl, close: async () => {} };
  });

  afterAll(async () => {
    await server.close();
  });

  it("reveals the server-rendered page when browser assets fail", async (t) => {
    const page = await t.serve(sharedServer);
    await page.route("**/assets/**", (route) => route.abort("failed"));

    const response = await page.goto(routes.home.href());
    expect(response?.ok()).toBe(true);

    const overlay = page.locator(".loading-screen-overlay");
    await expect(overlay).toBeVisible();
    await fastForwardLoadingScreenFailsafe(overlay);

    await expect(overlay).toBeHidden();
    await expect(page.locator("main")).toBeVisible();
  });

  it("keeps the server-rendered page visible when browser assets arrive late", async (t) => {
    const page = await t.serve(sharedServer);
    const particleCanvasReleased = Promise.withResolvers<void>();
    const particleCanvasRequested = Promise.withResolvers<void>();
    await page.route("**/assets/**", async (route) => {
      if (route.request().url().includes("particle-canvas")) {
        particleCanvasRequested.resolve();
        await particleCanvasReleased.promise;
      }
      await route.continue();
    });

    const response = await page.goto(routes.home.href());
    expect(response?.ok()).toBe(true);
    await particleCanvasRequested.promise;
    const overlay = page.locator(".loading-screen-overlay");
    await expect(overlay).toBeVisible();
    await fastForwardLoadingScreenFailsafe(overlay);
    await expect(overlay).toBeHidden();
    await expect(page.locator("main")).toBeVisible();
    await page.evaluate(() => {
      const root = document.documentElement;
      root.dataset.loadingScreenReappeared = "false";
      const checkOverlay = () => {
        const element = document.querySelector(".loading-screen-overlay");
        if (!element) return;
        const style = getComputedStyle(element);
        if (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) > 0
        ) {
          root.dataset.loadingScreenReappeared = "true";
        }
      };
      new MutationObserver(checkOverlay).observe(root, {
        attributes: true,
        childList: true,
        subtree: true,
      });
      const sampleAnimationFrames = () => {
        checkOverlay();
        requestAnimationFrame(sampleAnimationFrames);
      };
      requestAnimationFrame(sampleAnimationFrames);
    });

    particleCanvasReleased.resolve();
    await expect(page.locator("canvas").first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(overlay).toBeHidden();
    expect(
      await page.locator("html").getAttribute("data-loading-screen-reappeared"),
    ).toBe("false");
  });

  it("keeps create-command menu keyboard interactions local", async (t) => {
    const page = await t.serve(sharedServer);
    await page.setViewportSize({ width: 1600, height: 1000 });

    const response = await page.goto(routes.home.href());
    expect(response?.ok()).toBe(true);
    await expect(page.locator(".loading-screen-overlay")).toBeHidden({
      timeout: 10_000,
    });

    const scrollY = await page.evaluate(() => window.scrollY);
    const trigger = page.getByRole("button", {
      name: "Choose a package runner",
    });
    const listbox = page.getByRole("listbox");
    const copyButton = page.getByRole("button", {
      name: "Copy create command",
    });
    const firstSectionLink = page.getByRole("link", {
      name: "Fully Stacked",
    });

    await trigger.focus();
    await page.keyboard.press("Tab");
    await expect(copyButton).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(firstSectionLink).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(copyButton).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(trigger).toBeFocused();

    await trigger.click();
    await expect(listbox).toBeVisible();
    await expect(listbox).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);

    await page.keyboard.press("Escape");

    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(listbox).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);

    await trigger.click();
    await expect(listbox).toBeVisible();
    await expect(listbox).toBeFocused();
    await page.keyboard.press("ArrowDown");

    await expect(page.getByRole("option", { name: "pnpm" })).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await page.keyboard.press("b");
    await expect(page.getByRole("option", { name: "Bun" })).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    await expect(page).toHaveURL(new RegExp(`${routes.home.href()}$`));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);

    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await page.keyboard.press("b");

    await expect(trigger).toContainText("Bun");
    await expect(
      page.locator("code").filter({
        hasText: `bunx remix new ${landingContent.projectDirectory}`,
      }),
    ).toHaveText(`bunx remix new ${landingContent.projectDirectory}`);
    await expect(page).toHaveURL(new RegExp(`${routes.home.href()}$`));
  });

  it("links Single Package to its section and scrolls there", async (t) => {
    const page = await t.serve(sharedServer);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(routes.home.href());
    await expect(page.locator(".loading-screen-overlay")).toBeHidden();

    const link = page.getByRole("link", {
      name: "Single Package",
      exact: true,
    });
    await expect(link).toHaveAttribute("href", "#single-package");
    await link.click();

    await expect(page).toHaveURL(/#single-package$/);
    await expect(page.locator("#single-package")).toBeVisible();
    await expect(
      page.getByRole("tablist", { name: "Remix stack layers" }),
    ).toBeInViewport();
  });

  it("keeps the particle scene visible after resizing with reduced motion", async (t) => {
    const page = await t.serve(sharedServer);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 800, height: 500 });

    const response = await page.goto(routes.home.href());
    expect(response?.ok()).toBe(true);
    await expect(page.locator("canvas").first()).toBeVisible({
      timeout: 15_000,
    });
    await expect.poll(() => litPixelRatio(page)).toBeGreaterThan(0.1);

    for (let i = 1; i <= 5; i++) {
      await page.setViewportSize({ width: 800 + i * 20, height: 500 + i * 20 });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          ),
      );
    }

    await expect.poll(() => litPixelRatio(page)).toBeGreaterThan(0.1);
  });

  it("navigates stack layers and examples with the keyboard", async (t) => {
    const page = await t.serve(sharedServer);
    const response = await page.goto(routes.home.href());
    expect(response?.ok()).toBe(true);

    await expect(
      page.locator('nav[aria-label="Primary"] a[href="/blog"]').first(),
    ).toBeVisible();

    const stackLayers = page.getByRole("tablist", {
      name: "Remix stack layers",
    });
    const server = stackLayers.getByRole("tab", {
      name: "Server",
      exact: true,
    });
    const data = stackLayers.getByRole("tab", { name: "Data", exact: true });
    const auth = stackLayers.getByRole("tab", { name: "Auth", exact: true });
    const assets = stackLayers.getByRole("tab", {
      name: "Assets",
      exact: true,
    });
    const components = stackLayers.getByRole("tab", {
      name: "Components",
      exact: true,
    });
    const ui = stackLayers.getByRole("tab", { name: "UI", exact: true });

    await server.focus();
    await server.press("ArrowRight");
    await expect(data).toBeFocused();
    await expect(data).toHaveAttribute("aria-selected", "true");
    await data.press("ArrowRight");
    await expect(auth).toBeFocused();
    await auth.press("ArrowRight");
    await expect(assets).toBeFocused();
    await expect(assets).toHaveAttribute("aria-selected", "true");

    const assetExamples = page.getByRole("tablist", {
      name: "Assets examples",
    });
    const assetServer = assetExamples.getByRole("tab", {
      name: "Server",
      exact: true,
    });
    const caching = assetExamples.getByRole("tab", {
      name: "Caching",
      exact: true,
    });
    const importMaps = assetExamples.getByRole("tab", {
      name: "Import maps",
      exact: true,
    });

    await expect(assetServer).toHaveAttribute("aria-selected", "true");
    await assetServer.focus();
    await assetServer.press("ArrowRight");
    await expect(caching).toBeFocused();
    await expect(caching).toHaveAttribute("aria-selected", "true");
    await caching.press("ArrowRight");
    await expect(importMaps).toBeFocused();
    await expect(importMaps).toHaveAttribute("aria-selected", "true");

    await assets.focus();
    await assets.press("ArrowRight");
    await expect(components).toBeFocused();
    await expect(components).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("tablist", { name: "Components examples" }),
    ).toBeVisible();
    await components.press("ArrowRight");
    await expect(ui).toBeFocused();
    await expect(ui).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("tablist", { name: "UI examples" }),
    ).toBeVisible();
  });
});
