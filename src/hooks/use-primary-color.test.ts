import { beforeEach, describe, expect, it, vi } from "vitest";
import { initPrimaryColor, PRIMARY_COLORS, setPrimaryColor } from "@/hooks/use-primary-color";

const EMERALD = "#10b981";
const VIOLET = "#8b5cf6";
const primary = () => document.documentElement.style.getPropertyValue("--primary");

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.style.removeProperty("--primary");
});

describe("primary colour", () => {
  it("applies the saved colour at startup", () => {
    localStorage.setItem("zeni.primaryColor", VIOLET);
    initPrimaryColor();
    expect(primary()).toBe(VIOLET);
  });

  it("applies a saved custom colour at startup", () => {
    localStorage.setItem("zeni.primaryColor", "#123456");
    initPrimaryColor();
    expect(primary()).toBe("#123456");
  });

  it("falls back to emerald for a missing, unknown or unreadable value", () => {
    initPrimaryColor();
    expect(primary()).toBe(EMERALD);

    localStorage.setItem("zeni.primaryColor", VIOLET);
    initPrimaryColor();
    localStorage.setItem("zeni.primaryColor", "tomato");
    initPrimaryColor();
    expect(primary()).toBe(EMERALD);

    localStorage.setItem("zeni.primaryColor", VIOLET);
    initPrimaryColor();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    initPrimaryColor();
    expect(primary()).toBe(EMERALD);
  });

  it("still applies a colour when saving throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    setPrimaryColor(VIOLET);
    expect(primary()).toBe(VIOLET);
  });

  it("every preset keeps 4.5:1 against the primary button's dark text", () => {
    expect(PRIMARY_COLORS.map((preset) => preset.value)).toEqual([
      EMERALD,
      "#14b8a6",
      "#0ea5e9",
      "#3b82f6",
      VIOLET,
      "#ec4899",
      "#84cc16",
    ]);
    for (const { value } of PRIMARY_COLORS) {
      expect((luminance(value) + 0.05) / (luminance("#0a0a0a") + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
