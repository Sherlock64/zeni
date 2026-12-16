import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { TextSizeCard } from "@/components/text-size-card";
import { initTextSize } from "@/hooks/use-text-size";

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function resize(innerWidth: number, innerHeight: number) {
  Object.assign(window, { innerWidth, innerHeight });
  fireEvent(window, new Event("resize"));
}

beforeEach(() => {
  localStorage.clear();
  resize(1920, 1080);
  initTextSize();
});

it("shows the sizes with 100% chosen by default and names the shortcuts", () => {
  render(<TextSizeCard />);
  screen.getByRole("radiogroup", { name: "Text size" });
  expect(screen.getAllByRole("radio").map((radio) => radio.getAttribute("value"))).toEqual(["90", "100", "115", "130", "150"]);
  expect(screen.getByRole("radio", { name: "100% (default)" }).getAttribute("aria-checked")).toBe("true");
  screen.getByText(/Ctrl\+= or Ctrl\+\+ makes text bigger, Ctrl\+- smaller, Ctrl\+0 resets it/);
});

it("applies and saves the chosen size", () => {
  render(<TextSizeCard />);
  fireEvent.click(screen.getByRole("radio", { name: "130%" }));
  expect(document.documentElement.style.fontSize).toBe("130%");
  expect(localStorage.getItem("zeni.textSize")).toBe("130");
  expect(screen.getByRole("radio", { name: "130%" }).getAttribute("aria-checked")).toBe("true");
});

it("follows a size changed by a shortcut", () => {
  render(<TextSizeCard />);
  act(() => {
    fireEvent.keyDown(window, { key: "-", ctrlKey: true });
  });
  expect(screen.getByRole("radio", { name: "90%" }).getAttribute("aria-checked")).toBe("true");
});

it("has an info icon on the title and the radio group stays described by the shortcuts", () => {
  render(<TextSizeCard />);
  screen.getByRole("heading", { name: "Text size" });
  screen.getByRole("button", { name: "About Text size" });
  const group = screen.getByRole("radiogroup", { name: "Text size" });
  expect(document.getElementById(group.getAttribute("aria-describedby")!)?.textContent).toMatch(/Ctrl\+= or Ctrl\+\+ makes text bigger/);
});

it("greys out sizes above 100% in the smallest window", () => {
  const disabled = () =>
    screen.getAllByRole<HTMLButtonElement>("radio").filter((radio) => radio.disabled).map((radio) => radio.getAttribute("value"));
  render(<TextSizeCard />);
  expect(screen.queryByText(/window/i)).toBeNull();
  act(() => resize(1200, 720));
  expect(disabled()).toEqual(["115", "130", "150"]);
  screen.getByText(/window/i);
  act(() => resize(1920, 1080));
  expect(disabled()).toEqual([]);
  expect(screen.queryByText(/window/i)).toBeNull();
});
