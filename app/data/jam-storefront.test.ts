import { describe, it, type TestContext } from "remix/test";
import { expect } from "remix/assert";

import { createCart, getPhotos, getProduct } from "./jam-storefront.ts";
import { env } from "../utils/env.ts";

describe("Jam Storefront", () => {
  it("returns stable unavailable states when Storefront is not configured", async (t) => {
    setStorefrontToken(t, undefined);

    await expect(getProduct("tickets")).resolves.toEqual({
      id: "unavailable",
      price: "399.00",
      productId: "unavailable",
      availableForSale: false,
      unavailableReason: "storefront",
    });
    await expect(getPhotos("gallery")).resolves.toEqual([]);
    await expect(
      createCart({ productId: "variant", quantity: 1 }),
    ).resolves.toEqual({ error: "Ticket checkout is unavailable right now" });
  });

  it("normalizes product data returned by Storefront", async (t) => {
    mockStorefront(t, async () =>
      Response.json({
        data: {
          product: {
            id: "gid://shopify/Product/2026",
            variants: {
              edges: [
                {
                  node: {
                    id: "gid://shopify/ProductVariant/2026",
                    price: { amount: "299" },
                    availableForSale: true,
                    quantityRule: { minimum: 2, maximum: 8, increment: 2 },
                  },
                },
              ],
            },
          },
        },
      }),
    );

    await expect(getProduct("tickets")).resolves.toEqual({
      id: "gid://shopify/Product/2026",
      price: "299.00",
      productId: "gid://shopify/ProductVariant/2026",
      availableForSale: true,
      quantityRule: { minimum: 2, maximum: 8, increment: 2 },
    });
  });

  it("degrades safely when gallery requests fail", async (t) => {
    mockStorefront(t, async () => {
      throw new Error("Storefront unavailable");
    });

    await expect(getPhotos("gallery")).resolves.toEqual([]);
  });

  it("accepts trusted checkout URLs and rejects untrusted ones", async (t) => {
    let checkoutUrl = "https://jam.remix.run/cart/c/2026";
    mockStorefront(t, async (_input, init) => {
      let body = JSON.parse(String(init?.body));
      if (!body.query.includes("cartCreate")) {
        throw new Error("Unexpected Storefront operation");
      }

      return Response.json({
        data: {
          cartCreate: {
            cart: {
              id: "gid://shopify/Cart/2026",
              checkoutUrl,
              discountCodes: [],
            },
            userErrors: [],
            warnings: [],
          },
        },
      });
    });

    await expect(
      createCart({ productId: "variant", quantity: 1 }),
    ).resolves.toEqual({
      id: "gid://shopify/Cart/2026",
      checkoutUrl: "https://jam.remix.run/cart/c/2026",
      discountCode: undefined,
    });

    checkoutUrl = "https://attacker.example/checkout";
    await expect(
      createCart({ productId: "variant", quantity: 1 }),
    ).resolves.toEqual({ error: "Failed to create cart" });
  });
});

function setStorefrontToken(t: TestContext, token: string | undefined) {
  let hasOwn = Object.hasOwn(env, "PUBLIC_STOREFRONT_API_TOKEN");
  let previous = env.PUBLIC_STOREFRONT_API_TOKEN;
  if (token === undefined) {
    delete env.PUBLIC_STOREFRONT_API_TOKEN;
  } else {
    env.PUBLIC_STOREFRONT_API_TOKEN = token;
  }

  t.after(() => {
    if (hasOwn) {
      env.PUBLIC_STOREFRONT_API_TOKEN = previous;
    } else {
      delete env.PUBLIC_STOREFRONT_API_TOKEN;
    }
  });
}

function mockStorefront(t: TestContext, fetchImpl: typeof fetch) {
  setStorefrontToken(t, ["test", "token"].join("-"));
  t.mock.method(globalThis, "fetch", fetchImpl);
}
