import { describe, expect, it } from "vitest";
import {
  FOOTER_GAP,
  FOOTER_ROOM_MIN,
  footerRoom,
  isUnderFooter,
} from "./modal-footer";

describe("footerRoom", () => {
  it("keeps today's 112 px for the footer of 81 px that every sheet had", () => {
    expect(FOOTER_ROOM_MIN).toBe(112);
    expect(footerRoom(81)).toBe(112);
    expect(footerRoom(96)).toBe(112);
  });

  it("is the footer's real height plus the gap once that is more than 112", () => {
    expect(footerRoom(97)).toBe(113);
    expect(footerRoom(133)).toBe(133 + FOOTER_GAP);
    expect(footerRoom(141)).toBe(157);
    expect(footerRoom(149)).toBe(165);
  });

  it("rounds a fractional height up, so a half pixel is never left under the footer", () => {
    expect(footerRoom(140.2)).toBe(141 + FOOTER_GAP);
  });

  it("is never less than 112 when the height cannot be measured", () => {
    expect(footerRoom(0)).toBe(112);
    expect(footerRoom(-3)).toBe(112);
    expect(footerRoom(Number.NaN)).toBe(112);
    expect(footerRoom(Number.POSITIVE_INFINITY)).toBe(112);
  });
});

describe("isUnderFooter", () => {
  it("is true when the control reaches below the footer's top edge", () => {
    expect(isUnderFooter(456, 419)).toBe(true);
    expect(isUnderFooter(419.5, 419)).toBe(true);
  });

  it("is false for a control that ends at or above it", () => {
    expect(isUnderFooter(419, 419)).toBe(false);
    expect(isUnderFooter(300, 419)).toBe(false);
  });
});
