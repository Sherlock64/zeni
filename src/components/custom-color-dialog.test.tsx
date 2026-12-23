import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { PrimaryColorCard } from "@/components/primary-color-card";
import { HEX_COLOR_ERROR, initPrimaryColor } from "@/hooks/use-primary-color";
import { AMBER, BLACK, EMERALD, VIOLET } from "@/test-colors";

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
  render(<PrimaryColorCard />);
  fireEvent.click(custom());
  screen.getByRole("dialog", { name: "Custom colour" });
}

it("a typed hex colour recolours only the preview until it is used, then is saved", async () => {
  openCustom();
  expect(hexField().value).toBe(EMERALD);
  typeHex(AMBER.toUpperCase());
  expect(previewed()).toBe(AMBER);
  expect(primary()).toBe(EMERALD);
  expect(localStorage.getItem("zeni.primaryColor")).toBeNull();

  useColour();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(primary()).toBe(AMBER);
  expect(localStorage.getItem("zeni.primaryColor")).toBe(AMBER);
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
  typeHex(AMBER);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(primary()).toBe(EMERALD);
  expect(localStorage.getItem("zeni.primaryColor")).toBeNull();
  expect(screen.getByRole("radio", { name: "Emerald (default)" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(custom());
  expect(hexField().value).toBe(EMERALD);
});

it.each(["", "f59e0b", "#fff", `${AMBER}ff`, "#gggggg", "orange", ` ${AMBER}`])("shows an error for %j and keeps the colour", async (value) => {
  openCustom();
  typeHex(value);
  expect(previewed()).toBe(EMERALD);
  useColour();
  screen.getByText(HEX_COLOR_ERROR);
  expect(hexField().getAttribute("aria-invalid")).toBe("true");
  await waitFor(() => expect(document.activeElement).toBe(hexField()));
  expect(primary()).toBe(EMERALD);
  expect(localStorage.getItem("zeni.primaryColor")).toBeNull();

  typeHex(AMBER);
  expect(hexField().getAttribute("aria-invalid")).toBeNull();
});

it("a custom colour can be reopened, and a preset replaces it", async () => {
  localStorage.setItem("zeni.primaryColor", AMBER);
  initPrimaryColor();
  openCustom();
  expect(hexField().value).toBe(AMBER);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(screen.getByRole("radio", { name: "Violet" }));
  expect(primary()).toBe(VIOLET);
  expect(localStorage.getItem("zeni.primaryColor")).toBe(VIOLET);
  expect(custom().getAttribute("aria-checked")).toBe("false");
  expect(custom().style.background).toBe("var(--rainbow)");
});

it("arrow keys reach Custom without opening the dialog", async () => {
  render(<PrimaryColorCard />);
  const lime = screen.getByRole("radio", { name: "Lime" });
  lime.focus();
  fireEvent.keyDown(lime, { key: "ArrowRight" });
  await waitFor(() => expect(document.activeElement).toBe(custom()));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.keyUp(custom(), { key: "ArrowRight" });
  fireEvent.click(custom());
  screen.getByRole("dialog", { name: "Custom colour" });
});

it("the preview's nav item and focus ring follow the picked colour", () => {
  openCustom();
  typeHex(AMBER);
  const preview = document.querySelector<HTMLElement>("[data-slot=color-preview]");
  expect(preview?.style.getPropertyValue("--sidebar-primary")).toBe(AMBER);
  expect(preview?.style.getPropertyValue("--ring")).toBe(AMBER);
});

it("using the picker clears a hex error", async () => {
  openCustom();
  typeHex("orange");
  useColour();
  screen.getByText(HEX_COLOR_ERROR);
  fireEvent.keyDown(screen.getByRole("slider", { name: "Hue" }), { key: "ArrowRight", keyCode: 39 });
  await waitFor(() => expect(screen.queryByText(HEX_COLOR_ERROR)).toBeNull());
  expect(previewed()).toBe(hexField().value);
});

it("pressing the picker replaces bad hex text even when the colour stays the same", () => {
  openCustom();
  typeHex(BLACK);
  typeHex("orange");
  fireEvent.pointerDown(screen.getByRole("slider", { name: "Hue" }));
  expect(hexField().value).toBe(BLACK);
});

it("Custom still opens when an arrow key is released outside the choices", async () => {
  render(<PrimaryColorCard />);
  const lime = screen.getByRole("radio", { name: "Lime" });
  lime.focus();
  fireEvent.keyDown(lime, { key: "ArrowRight" });
  await waitFor(() => expect(document.activeElement).toBe(custom()));
  act(() => custom().blur());
  fireEvent.keyUp(document.body, { key: "ArrowRight" });
  fireEvent.click(custom());
  screen.getByRole("dialog", { name: "Custom colour" });
});
