import { expect } from "remix/assert";
import { describe, it } from "remix/test";
import { presets } from "./presets.ts";

describe("presets", () => {
  it("keeps the racecar rotation synchronized through the camera orbit", () => {
    const racecarIndex = presets.findIndex(
      (preset) => preset.name === "Racecar",
    );
    expect(racecarIndex).toBeGreaterThanOrEqual(0);
    const racecar = presets[racecarIndex];
    const underTheHood = presets[racecarIndex + 1];
    expect(underTheHood).toBeDefined();

    const racecarSpin = racecar.controls.find(
      (control) => control.id === "spin",
    )?.initial;
    const underTheHoodSpin = underTheHood.controls.find(
      (control) => control.id === "spin",
    )?.initial;

    expect(underTheHood.cameraTransition).toBe("orbit-left");
    expect(underTheHood.modelUrl).toBe(racecar.modelUrl);
    expect(underTheHood.modelSlot).toBe(racecar.modelSlot);
    expect(typeof racecarSpin).toBe("number");
    expect(underTheHoodSpin).toBe(racecarSpin);
  });
});
