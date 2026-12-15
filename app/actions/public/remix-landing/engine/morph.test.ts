import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import { getMorphBlend } from "./morph.ts";

describe("getMorphBlend", () => {
  it("interpolates between adjacent presets across the range", () => {
    expect(getMorphBlend(0, 5)).toEqual({ fromIndex: 0, toIndex: 1, blend: 0 });
    expect(getMorphBlend(1.5, 5)).toEqual({
      fromIndex: 1,
      toIndex: 2,
      blend: 0.5,
    });
    expect(getMorphBlend(4.25, 5)).toEqual({
      fromIndex: 4,
      toIndex: 5,
      blend: 0.25,
    });
  });

  it("clamps out-of-range and end-boundary morph values", () => {
    expect(getMorphBlend(-2, 5)).toEqual({
      fromIndex: 0,
      toIndex: 1,
      blend: 0,
    });
    expect(getMorphBlend(5, 5)).toEqual({
      fromIndex: 5,
      toIndex: 5,
      blend: 0,
    });
    expect(getMorphBlend(10, 5)).toEqual({
      fromIndex: 5,
      toIndex: 5,
      blend: 0,
    });
  });
});
