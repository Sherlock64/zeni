import { fireEvent, screen, waitFor } from "@testing-library/react";
import { AutoCategorizeSwitch } from "@/components/auto-categorize-switch";
import { backend, renderWithClient } from "@/test-setup";
import type { OllamaSettings } from "@/types/bindings/OllamaSettings";

const toggle = () => screen.getByRole("switch", { name: "Categorize new rows after each import" });

test("turns auto-categorize off once while busy and keeps the saved value", async () => {
  let resolve!: () => void;
  backend.on("set_auto_categorize", async (request: { enabled: boolean }) => {
    await new Promise<void>((r) => (resolve = r));
    return { ...(backend.get("ollama_settings") as OllamaSettings), autoCategorize: request.enabled };
  });
  renderWithClient(<AutoCategorizeSwitch />);

  await screen.findByRole("switch");
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  fireEvent.click(toggle());
  await waitFor(() => expect(toggle().getAttribute("aria-disabled")).toBe("true"));
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  // A repeat press while busy does nothing: the switch stays off.
  fireEvent.click(toggle());
  expect(toggle().getAttribute("aria-checked")).toBe("false");

  resolve();
  await waitFor(() => expect(toggle().getAttribute("aria-disabled")).toBe("false"));
  expect(toggle().getAttribute("aria-checked")).toBe("false");
});

test("shows the error and the old value when saving fails", async () => {
  backend.fail("set_auto_categorize", { kind: "NotFound", message: "Broke." });
  renderWithClient(<AutoCategorizeSwitch />);

  fireEvent.click(await screen.findByRole("switch"));
  expect(await screen.findByText("Couldn't save the setting")).toBeTruthy();
  expect(toggle().getAttribute("aria-checked")).toBe("true");
});
