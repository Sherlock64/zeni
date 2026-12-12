import { screen } from "@testing-library/react";
import { TextField } from "@/components/text-field";
import { renderWithClient } from "@/test-setup";

const describedText = (input: HTMLElement) =>
  input
    .getAttribute("aria-describedby")!
    .split(" ")
    .map((id) => document.getElementById(id)!.textContent);

it("puts the info icon after the label and describes the input by the info text", () => {
  renderWithClient(<TextField label="Port" info="Only this computer." hint="Default port: 11434." />);
  const input = screen.getByRole("textbox", { name: "Port" });
  const icon = screen.getByRole("button", { name: "About Port" });
  expect(describedText(input)).toContain("Only this computer.");
  expect(describedText(input)).toContain("Default port: 11434.");
  expect(document.querySelector("label")!.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("still describes the input by the info text when there is an error", () => {
  renderWithClient(<TextField label="Port" info="Only this computer." hint="Default port: 11434." error="Too high." />);
  const input = screen.getByRole("textbox", { name: "Port" });
  expect(describedText(input)).toContain("Only this computer.");
  expect(describedText(input)).toContain("Too high.");
  expect(screen.queryByText("Default port: 11434.")).toBeNull();
});
