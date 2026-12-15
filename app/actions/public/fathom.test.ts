import { describe, it, type TestContext } from "remix/test";
import { expect } from "remix/assert";
import { initFathomAnalytics } from "./fathom.ts";

type FathomLoad = NonNullable<
  NonNullable<Parameters<typeof initFathomAnalytics>[0]>["loadImpl"]
>;

function setWindow(t: TestContext, value: unknown) {
  let originalWindow = globalThis.window;
  t.after(() => {
    globalThis.window = originalWindow;
  });
  globalThis.window = value as Window & typeof globalThis;
}

describe("initFathomAnalytics", () => {
  it("does not load during server rendering", (t) => {
    let loadImpl = t.mock.fn<FathomLoad>();
    setWindow(t, undefined);

    initFathomAnalytics({ isDevelopment: false, loadImpl });

    expect(loadImpl).not.toHaveBeenCalled();
  });

  it("does not load Fathom in development", (t) => {
    let loadImpl = t.mock.fn<FathomLoad>();
    setWindow(t, {});

    initFathomAnalytics({ isDevelopment: true, loadImpl });

    expect(loadImpl).not.toHaveBeenCalled();
  });

  it("loads Fathom once outside development", (t) => {
    let loadImpl = t.mock.fn<FathomLoad>();
    setWindow(t, {});

    initFathomAnalytics({ isDevelopment: false, loadImpl });
    initFathomAnalytics({ isDevelopment: false, loadImpl });

    expect(loadImpl).toHaveBeenCalledTimes(1);
    expect(loadImpl).toHaveBeenCalledWith("IRVDGCHK", {
      url: "https://cdn.usefathom.com/script.js",
      spa: "history",
      excludedDomains: ["localhost"],
    });
  });
});
