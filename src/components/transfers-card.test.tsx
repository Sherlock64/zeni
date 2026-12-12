import { fireEvent, screen, waitFor } from "@testing-library/react";
import { TransfersCard } from "@/components/transfers-card";
import { backend, renderWithClient } from "@/test-setup";

const toggle = () => screen.getByRole("switch", { name: "Link transfers automatically on import" });

test("shows the saved setting and saves a change", async () => {
  backend.set("transfer_settings", { autoLink: true });
  renderWithClient(<TransfersCard />);

  await screen.findByRole("switch", { name: "Link transfers automatically on import" });
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  fireEvent.click(toggle());
  await waitFor(() => expect(backend.get("transfer_settings")).toEqual({ autoLink: false }));
  expect(toggle().getAttribute("aria-checked")).toBe("false");
});

test("shows the error and the old value when saving fails", async () => {
  backend.set("transfer_settings", { autoLink: true });
  backend.fail("set_transfer_settings", { kind: "NotFound", message: "Broke." });
  renderWithClient(<TransfersCard />);

  await screen.findByRole("switch", { name: "Link transfers automatically on import" });
  fireEvent.click(toggle());
  expect(await screen.findByText("Couldn't save the setting")).toBeTruthy();
  expect(toggle().getAttribute("aria-checked")).toBe("true");
});

test("the title has an info icon and keeps its heading name", async () => {
  renderWithClient(<TransfersCard />);
  expect(await screen.findByRole("button", { name: "About Transfers" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Transfers", level: 2 })).toBeTruthy();
});
