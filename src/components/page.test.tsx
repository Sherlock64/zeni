import { render, screen } from "@testing-library/react";
import { Page } from "@/components/page";

test("Page shows the title as a level-1 heading followed by the description", () => {
  render(
    <Page title="Settings" description="Manage Zeni">
      <p>body</p>
    </Page>,
  );
  const heading = screen.getByRole("heading", { level: 1, name: "Settings" });
  const description = screen.getByText("Manage Zeni");
  expect(heading.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole("region", { name: "Settings" }).textContent).toContain("body");
});
