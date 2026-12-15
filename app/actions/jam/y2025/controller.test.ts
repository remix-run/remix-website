import { expect } from "remix/assert";
import { describe, it } from "remix/test";

import { routes } from "../../../routes.ts";
import { createRouteTestRouter } from "../../../../test/setup.ts";
import jam2025Controller, { getEventStatus } from "./controller.tsx";

// The event runs Oct 10, 2025, 00:00–18:00 in Toronto (EDT, UTC-04:00). These
// assertions use absolute instants so the result must not depend on the
// machine's local timezone.
let instant = (iso: string) => new Date(iso).getTime();

describe("Remix Jam 2025 routes", () => {
  it("renders the newsletter signup fragment", async () => {
    let response = await createJam2025TestRouter().fetch(
      new URL(
        `${routes.jam.y2025.newsletterSignup.href()}?subscription=success`,
        "http://localhost:3000",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    let html = await response.text();
    expect(html).toContain('data-rmx-target="newsletter-subscribe"');
    expect(html).toContain('data-rmx-reset-scroll="manual"');
    expect(html).toContain("You're good to go");
  });

  it("renders the index document", async () => {
    let response = await createJam2025TestRouter().fetch(
      new URL(routes.jam.y2025.index.href(), "http://localhost:3000"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/html; charset=UTF-8",
    );
    let html = await response.text();
    expect(html).toContain("<title>Remix Jam 2025</title>");
    expect(html).toContain(
      'src="https://www.youtube.com/embed/xt_iEOn2a6Y?si=paROll6GT5taxAdl"',
    );
    expect(html).toContain('data-rmx-target="newsletter-subscribe"');
  });
});

describe("Jam 2025 getEventStatus", () => {
  it("classifies instants across the Oct 10, 2025 EDT event window regardless of timezone offset", () => {
    expect(getEventStatus(instant("2025-10-09T23:59:59-04:00"))).toBe("before");
    expect(getEventStatus(instant("2025-10-10T00:00:00-04:00"))).toBe("live");
    // 16:00Z on Oct 10 is 12:00 EDT, squarely inside the event window.
    expect(getEventStatus(instant("2025-10-10T16:00:00Z"))).toBe("live");
    expect(getEventStatus(instant("2025-10-10T18:00:00-04:00"))).toBe("after");
  });
});

function createJam2025TestRouter() {
  let router = createRouteTestRouter();
  router.map(routes.jam.y2025, jam2025Controller);
  return router;
}
