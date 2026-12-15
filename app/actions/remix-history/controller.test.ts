import { describe, it } from "remix/test";
import { expect } from "remix/assert";

import remixHistoryController from "./controller.tsx";
import { routes } from "../../routes.ts";
import { createRouteTestRouter } from "../../../test/setup.ts";

describe("Remix history route", () => {
  it("renders the history document", async () => {
    let router = createRouteTestRouter();
    router.map(routes.remixHistory, remixHistoryController);

    let response = await router.fetch(
      new URL(routes.remixHistory.index.href(), "http://localhost:3000"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")?.toLowerCase()).toBe(
      "text/html; charset=utf-8",
    );
    let html = await response.text();
    expect(html).toMatch(/^<!DOCTYPE html>/i);
    expect(html).toContain("<title>The History of Remix</title>");
    expect(html).toMatch(/<main[ >]/);
  });
});
