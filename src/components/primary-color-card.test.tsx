import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { PrimaryColorCard } from "@/components/primary-color-card";
import { initPrimaryColor, PRIMARY_COLORS } from "@/hooks/use-primary-color";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.style.removeProperty("--primary");
  initPrimaryColor();
});

it("shows the seven presets and Custom as swatches, with Emerald selected by default", () => {
  render(<PrimaryColorCard />);
  screen.getByRole("radiogroup", { name: "Primary colour" });
  expect(screen.getAllByRole("radio")).toHaveLength(8);
  const swatches = [
    ["Emerald (default)", "rgb(16, 185, 129)"],
    ["Teal", "rgb(20, 184, 166)"],
    ["Sky", "rgb(14, 165, 233)"],
    ["Blue", "rgb(59, 130, 246)"],
    ["Violet", "rgb(139, 92, 246)"],
    ["Pink", "rgb(236, 72, 153)"],
    ["Lime", "rgb(132, 204, 22)"],
  ];
  for (const [name, color] of swatches) {
    expect(screen.getByRole("radio", { name }).style.backgroundColor).toBe(color);
  }
  expect(screen.getByRole("radio", { name: "Emerald (default)" }).getAttribute("aria-checked")).toBe("true");
});

it("picking a preset changes the primary colour at once and saves it", () => {
  render(<PrimaryColorCard />);
  fireEvent.click(screen.getByRole("radio", { name: "Violet" }));
  const violet = PRIMARY_COLORS.find((preset) => preset.name === "Violet")?.value;
  expect(document.documentElement.style.getPropertyValue("--primary")).toBe(violet);
  expect(localStorage.getItem("zeni.primaryColor")).toBe(violet);
  expect(screen.getByRole("radio", { name: "Violet" }).getAttribute("aria-checked")).toBe("true");
});
