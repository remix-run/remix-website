import { describe, it, type TestContext } from "remix/test";
import { expect } from "remix/assert";

import { env } from "../../../utils/env.ts";
import { remixJam2026Ticket } from "./public/ticket-data.ts";
import {
  createTicketCheckout,
  submitTicketCheckout,
  type Jam2026Product,
} from "./ticket-checkout.ts";

describe("Jam 2026 ticket checkout", () => {
  it("rejects missing, malformed, out-of-range, and mismatched ticket inputs", async () => {
    for (let [quantity, error] of [
      [null, "Invalid ticket request"],
      ["", "Invalid ticket request"],
      ["  ", "Invalid ticket request"],
      ["0", "Invalid ticket request"],
      ["1.5", "Invalid quantity"],
      ["11", "Invalid ticket request"],
      ["2abc", "Invalid ticket request"],
    ]) {
      let result = await submitTicketCheckout({
        formData: ticketFormData({ quantity }),
        product: availableProduct(),
      });

      expect(result).toMatchObject({ status: 400, ticketCheckout: { error } });
    }

    let mismatched = await submitTicketCheckout({
      formData: ticketFormData({ productId: "not-the-ticket" }),
      product: availableProduct(),
    });
    expect(mismatched).toMatchObject({
      status: 400,
      ticketCheckout: { error: "Invalid ticket selection" },
    });
  });

  it("enforces Storefront quantity minimum, increment, and maximum", async (t) => {
    mockCheckoutStorefront(t);
    let product = availableProduct({
      quantityRule: { minimum: 2, maximum: 6, increment: 2 },
    });

    for (let quantity of ["1", "3", "7"]) {
      let result = await submitTicketCheckout({
        formData: ticketFormData({ quantity }),
        product,
      });
      expect(result).toMatchObject({
        status: 400,
        ticketCheckout: { error: "Invalid quantity" },
      });
    }

    let accepted = await submitTicketCheckout({
      formData: ticketFormData({ quantity: "4" }),
      product,
    });
    expect(accepted).toEqual({
      checkoutUrl: "https://jam.remix.run/checkouts/2026",
    });
  });

  it("renders actionable unavailable and sold-out states", async () => {
    let cases: Array<[Jam2026Product | null, string]> = [
      [null, "Ticket checkout is unavailable right now"],
      [
        availableProduct({
          availableForSale: false,
          unavailableReason: "storefront",
        }),
        "Ticket checkout is unavailable right now",
      ],
      [
        availableProduct({
          availableForSale: false,
          unavailableReason: "product",
        }),
        "Tickets are not available yet",
      ],
      [
        availableProduct({ availableForSale: false }),
        "Tickets are sold out or unavailable",
      ],
    ];

    for (let [product, error] of cases) {
      let result = await submitTicketCheckout({
        formData: ticketFormData(),
        product,
      });
      expect(result).toMatchObject({
        status: 200,
        ticketCheckout: { error },
      });
    }
  });

  it("clamps rendered quantity controls and omits productId when unavailable", () => {
    expect(
      createTicketCheckout({
        initialQuantity: 9,
        product: availableProduct({
          quantityRule: { minimum: 1, maximum: 4, increment: 1 },
        }),
      }),
    ).toEqual({
      availableForSale: true,
      discountCode: undefined,
      error: undefined,
      initialQuantity: 4,
      maxQuantity: 4,
      productId: "gid://shopify/ProductVariant/2026",
    });

    expect(
      createTicketCheckout({
        initialQuantity: 0,
        product: availableProduct({
          availableForSale: false,
          unavailableReason: "storefront",
        }),
      }),
    ).toEqual({
      availableForSale: false,
      discountCode: undefined,
      error: undefined,
      initialQuantity: 1,
      maxQuantity: 10,
      productId: undefined,
    });
  });
});

function ticketFormData({
  productId = "gid://shopify/ProductVariant/2026",
  quantity = "2",
}: { productId?: string; quantity?: string | null } = {}) {
  let formData = new FormData();
  formData.set("ticketType", remixJam2026Ticket.type);
  formData.set("productId", productId);
  if (quantity !== null) formData.set("quantity", quantity);
  return formData;
}

function availableProduct(
  overrides: Partial<Jam2026Product> = {},
): Jam2026Product {
  return {
    id: "gid://shopify/Product/2026",
    price: "399.00",
    productId: "gid://shopify/ProductVariant/2026",
    availableForSale: true,
    quantityRule: undefined,
    unavailableReason: undefined,
    ...overrides,
  };
}

function mockCheckoutStorefront(t: TestContext) {
  let originalToken = env.PUBLIC_STOREFRONT_API_TOKEN;
  env.PUBLIC_STOREFRONT_API_TOKEN = "test-storefront-token";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data: {
        cartCreate: {
          cart: {
            id: "gid://shopify/Cart/2026",
            checkoutUrl: "https://jam.remix.run/checkouts/2026",
            discountCodes: [],
          },
          userErrors: [],
          warnings: [],
        },
      },
    }),
  );
  t.after(() => {
    env.PUBLIC_STOREFRONT_API_TOKEN = originalToken;
  });
}
