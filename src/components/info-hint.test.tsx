import { act, fireEvent, render, screen } from "@testing-library/react";
import { InfoHint } from "@/components/info-hint";

const renderHint = () =>
  render(
    <InfoHint label="Port" id="port-info">
      Only this computer.
    </InfoHint>,
  );
const tokens = (element: Element) => element.className.split(/\s+/);
const content = async () => {
  await screen.findByRole("tooltip");
  return document.querySelector('[data-slot="tooltip-content"]')!;
};

it("opens the tooltip on focus and on hover", async () => {
  renderHint();
  const button = screen.getByRole("button", { name: "About Port" });
  act(() => button.focus());
  expect((await screen.findByRole("tooltip")).textContent).toBe("Only this computer.");
  fireEvent.blur(button);
  fireEvent.pointerMove(button);
  expect((await screen.findByRole("tooltip")).textContent).toBe("Only this computer.");
});

it("is a bare button with a focus-visible ring only", () => {
  renderHint();
  const button = screen.getByRole("button", { name: "About Port" });
  expect(button.getAttribute("type")).toBe("button");
  expect(tokens(button).filter((token) => /^(border|bg-)/.test(token))).toEqual([]);
  expect(tokens(button).some((token) => token.startsWith("focus-visible:ring"))).toBe(true);
  expect(tokens(button).some((token) => token.startsWith("focus:ring"))).toBe(false);
});

it("is muted and darkens to the foreground colour on hover", () => {
  renderHint();
  const classes = tokens(screen.getByRole("button", { name: "About Port" }));
  expect(classes).toContain("text-muted-foreground");
  expect(classes).toContain("hover:text-foreground");
});

it("keeps exactly the hint text hidden under the given id", () => {
  renderHint();
  const target = document.getElementById("port-info")!;
  expect(target.hidden).toBe(true);
  expect(target.textContent).toBe("Only this computer.");
});

it("shows the tooltip in popover colours, not the inverted default", async () => {
  renderHint();
  act(() => screen.getByRole("button", { name: "About Port" }).focus());
  const classes = tokens(await content());
  expect(classes).toContain("bg-popover");
  expect(classes).toContain("text-popover-foreground");
  expect(classes).toContain("border");
  expect(classes).not.toContain("bg-foreground");
});
