import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { beforeEach, expect, it } from "vitest";
import { PrimaryColorCard } from "@/components/primary-color-card";
import { initPrimaryColor } from "@/hooks/use-primary-color";

const VIOLET = "#8b5cf6";
const EMERALD = "#10b981";
const primary = () => document.documentElement.style.getPropertyValue("--primary");
const custom = () => screen.getByRole("radio", { name: "Custom" });
const hexField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Hex colour" });
const typeHex = (value: string) => fireEvent.change(hexField(), { target: { value } });
const useColour = () => fireEvent.click(screen.getByRole("button", { name: "Use this colour" }));
const previewed = () => document.querySelector<HTMLElement>("[data-slot=color-preview]")?.style.getPropertyValue("--primary");

beforeEach(() => {
  localStorage.clear();
  initPrimaryColor();
});

function openCustom() {
  render(createElement(PrimaryColorCard));
  fireEvent.click(custom());
  screen.getByRole("dialog", { name: "Custom colour" });
}

it("a typed hex colour recolours only the preview until it is used, then is saved", async () => {
  openCustom();
  expect(hexField().value).toBe(EMERALD);
  typeHex("#F59E0B");
  expect(previewed()).toBe("#f59e0b");
  expect(primary()).toBe(EMERALD);
  expect(localStorage.getItem("zeni.primaryColor")).toBeNull();

  useColour();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(primary()).toBe("#f59e0b");
  expect(localStorage.getItem("zeni.primaryColor")).toBe("#f59e0b");
  expect(custom().getAttribute("aria-checked")).toBe("true");
  expect(custom().style.background).toBe("rgb(245, 158, 11)");
  expect(document.activeElement).toBe(custom());
});

it("the picker updates the hex field and the preview", async () => {
  openCustom();
  fireEvent.keyDown(screen.getByRole("slider", { name: "Hue" }), { key: "ArrowRight", keyCode: 39 });
  await waitFor(() => expect(hexField().value).not.toBe(EMERALD));
  expect(hexField().value).toMatch(/^#[0-9a-f]{6}$/);
  expect(previewed()).toBe(hexField().value);
  expect(primary()).toBe(EMERALD);
});

it("Cancel changes nothing, and the next open starts from the current colour", async () => {
  openCustom();
  typeHex("#f59e0b");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(primary()).toBe(EMERALD);
  expect(localStorage.getItem("zeni.primaryColor")).toBeNull();
  expect(screen.getByRole("radio", { name: "Emerald (default)" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(custom());
  expect(hexField().value).toBe(EMERALD);
});

it.each(["", "f59e0b", "#fff", "#f59e0bff", "#gggggg", "orange", " #f59e0b"])("shows an error for %j and keeps the colour", async (value) => {
  openCustom();
  typeHex(value);
  expect(previewed()).toBe(EMERALD);
  useColour();
  screen.getByText("Enter # and six digits or letters a to f, like #1a2b3c.");
  expect(hexField().getAttribute("aria-invalid")).toBe("true");
  await waitFor(() => expect(document.activeElement).toBe(hexField()));
  expect(primary()).toBe(EMERALD);
  expect(localStorage.getItem("zeni.primaryColor")).toBeNull();

  typeHex("#f59e0b");
  expect(hexField().getAttribute("aria-invalid")).toBeNull();
});

it("a custom colour can be reopened, and a preset replaces it", async () => {
  localStorage.setItem("zeni.primaryColor", "#f59e0b");
  initPrimaryColor();
  openCustom();
  expect(hexField().value).toBe("#f59e0b");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(screen.getByRole("radio", { name: "Violet" }));
  expect(primary()).toBe(VIOLET);
  expect(localStorage.getItem("zeni.primaryColor")).toBe(VIOLET);
  expect(custom().getAttribute("aria-checked")).toBe("false");
  expect(custom().style.background).toBe("var(--rainbow)");
});

it("arrow keys reach Custom without opening the dialog", async () => {
  render(createElement(PrimaryColorCard));
  const lime = screen.getByRole("radio", { name: "Lime" });
  lime.focus();
  fireEvent.keyDown(lime, { key: "ArrowRight" });
  await waitFor(() => expect(document.activeElement).toBe(custom()));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.keyUp(custom(), { key: "ArrowRight" });
  fireEvent.click(custom());
  screen.getByRole("dialog", { name: "Custom colour" });
});
