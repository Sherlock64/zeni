import { fireEvent, render, screen } from "@testing-library/react";
import { CategoryPill } from "@/components/category-pill";

const tokens = (element: Element) => element.className.split(/\s+/);

test("a plain pill shows the name with no review marks", () => {
  render(<CategoryPill name="Groceries" />);
  const pill = screen.getByText("Groceries").closest("[data-slot='category-pill']")!;
  expect(pill).toBeTruthy();
  expect(tokens(pill)).not.toContain("border-dashed");
  expect(tokens(pill)).not.toContain("border-warning");
  expect(screen.queryByText("Needs review")).toBeNull();
});

test("needsReview makes a dashed warning pill with sr-only Needs review text", () => {
  render(<CategoryPill name="Groceries" needsReview />);
  const pill = screen.getByText("Groceries").closest("[data-slot='category-pill']")!;
  expect(tokens(pill)).toContain("border-dashed");
  expect(tokens(pill)).toContain("border-warning");
  const hidden = screen.getByText("Needs review");
  expect(tokens(hidden)).toContain("sr-only");
});

test("needsReview shows a Needs review tooltip on hover", async () => {
  render(<CategoryPill name="Groceries" needsReview />);
  fireEvent.pointerMove(screen.getByText("Groceries"));
  expect((await screen.findByRole("tooltip")).textContent).toBe("Needs review");
});

test("a plain pill has no tooltip", () => {
  render(<CategoryPill name="Groceries" />);
  fireEvent.pointerMove(screen.getByText("Groceries"));
  expect(screen.queryByRole("tooltip")).toBeNull();
});

test("a plain pill carries its name as a title so truncated names stay readable", () => {
  render(<CategoryPill name="Groceries" />);
  expect(screen.getByText("Groceries").closest("[data-slot='category-pill']")!.getAttribute("title")).toBe("Groceries");
});
