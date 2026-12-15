import { expect } from "remix/assert";
import { describe, it, type TestContext } from "remix/test";

import { routes } from "../../../../routes.ts";
import { env } from "../../../../utils/env.ts";
import { createRouteTestRouter } from "../../../../../test/setup.ts";
import jam2025TicketController from "./controller.tsx";
import { parseTicketPurchaseSubmission } from "./page.tsx";

describe("Jam 2025 ticket submission", () => {
  it("rejects missing, blank, non-integer, and out-of-range quantities", () => {
    for (let quantity of [null, "", "  ", "0", "1.5", "11", "2abc"]) {
      let formData = new FormData();
      formData.set("productId", "ticket-id");
      if (quantity !== null) formData.set("quantity", quantity);

      expect(parseTicketPurchaseSubmission(formData)).toEqual({
        success: false,
        error: "Invalid ticket request",
      });
    }
  });

  it("rejects a mismatched product without creating a checkout cart", async (t) => {
    let { cartCreateCalls } = mockStorefront(t);
    let response = await submitTicket({
      productId: "not-the-ticket",
      quantity: "1",
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.text()).toContain("Invalid ticket selection");
    expect(cartCreateCalls).toEqual([]);
  });

  it("redirects a valid purchase to the trusted checkout", async (t) => {
    let { cartCreateCalls } = mockStorefront(t);
    let response = await submitTicket({
      productId: "gid://shopify/ProductVariant/2025",
      quantity: "2",
    });

    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "https://jam.remix.run/checkouts/2025",
    );
    expect(cartCreateCalls).toEqual([
      {
        lines: [
          { merchandiseId: "gid://shopify/ProductVariant/2025", quantity: 2 },
        ],
      },
    ]);
  });
});

async function submitTicket(fields: { productId: string; quantity: string }) {
  let router = createRouteTestRouter();
  router.map(routes.jam.y2025.ticket, jam2025TicketController);
  let body = new URLSearchParams(fields);

  return router.fetch(
    new Request(
      new URL(routes.jam.y2025.ticket.action.href(), "http://localhost:3000"),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body,
        redirect: "manual",
      },
    ),
  );
}

function mockStorefront(t: TestContext) {
  let originalToken = env.PUBLIC_STOREFRONT_API_TOKEN;
  let cartCreateCalls: Array<Record<string, unknown>> = [];

  env.PUBLIC_STOREFRONT_API_TOKEN = "test-storefront-token";
  let storefrontFetch: typeof fetch = async (_input, init) => {
    let body = JSON.parse(String(init?.body ?? "{}"));
    if (body.query.includes("cartCreate")) {
      cartCreateCalls.push(body.variables?.cartInput);
      return Response.json({
        data: {
          cartCreate: {
            cart: {
              id: "gid://shopify/Cart/2025",
              checkoutUrl: "https://jam.remix.run/checkouts/2025",
              discountCodes: [],
            },
            userErrors: [],
            warnings: [],
          },
        },
      });
    }

    return Response.json({
      data: {
        product: {
          id: "gid://shopify/Product/2025",
          variants: {
            edges: [
              {
                node: {
                  id: "gid://shopify/ProductVariant/2025",
                  price: { amount: "399.00" },
                  availableForSale: true,
                },
              },
            ],
          },
        },
      },
    });
  };
  t.mock.method(globalThis, "fetch", storefrontFetch);

  t.after(() => {
    env.PUBLIC_STOREFRONT_API_TOKEN = originalToken;
  });

  return { cartCreateCalls };
}
