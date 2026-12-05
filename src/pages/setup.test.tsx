import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useSecurityStatus } from "@/hooks/use-security-status";
import { routingNumberValid } from "@/lib/validation";
import { SetupPage } from "@/pages/setup";
import { backend, never, renderWithClient } from "@/test-setup";
import type { Account } from "@/types/bindings/Account";

const codes = Array.from({ length: 8 }, (_, i) => `AAAAA-BBBBB-CCCCC-DDDD${i}`);
beforeEach(() => {
  backend.set("security_status", { state: "needsSetup", defaultOwner: "sam" });
  backend.set("list_accounts", []);
});

// What the shell's gate sees; it swaps setup for the app once this reads unlocked.
function Gate() {
  return <output aria-label="Gate">{useSecurityStatus().data?.state}</output>;
}

function renderPage() {
  renderWithClient(
    <>
      <Gate />
      <SetupPage defaultOwner="sam" />
    </>,
  );
}
const gate = () => screen.getByRole("status", { name: "Gate", hidden: true }).textContent;

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const errorOf = (label: string) => {
  const ids = screen.getByLabelText(label).getAttribute("aria-describedby") ?? "";
  return ids.split(" ").map((id) => document.getElementById(id)?.textContent).join(" ");
};

function fillValid() {
  type("Master password", "correct horse battery");
  type("Confirm master password", "correct horse battery");
  type("Bank name", "Example Bank");
  type("Account number", "000123456789");
  type("Routing number", "011000015");
}

test("checks routing numbers with the ABA checksum", () => {
  expect(routingNumberValid("011000015")).toBe(true);
  expect(routingNumberValid("0110 00015")).toBe(true);
  expect(routingNumberValid("011000016")).toBe(false);
  expect(routingNumberValid("01100001")).toBe(false);
});

test("shows every validation error on submit, focuses the first, and saves nothing", async () => {
  renderPage();
  type("Account name", " ");
  fireEvent.click(screen.getByRole("button", { name: "Set up Zeni" }));
  expect(errorOf("Master password")).toBe("Use at least 12 characters.");
  expect(errorOf("Account name")).toBe("Enter an account name.");
  expect(errorOf("Bank name")).toBe("Enter the bank name.");
  expect(errorOf("Account number")).toBe("Use 4 to 17 digits.");
  expect(errorOf("Routing number")).toBe("Enter a valid 9-digit routing number.");
  expect(screen.getByLabelText("Owner").getAttribute("aria-invalid")).toBeNull();
  expect(document.activeElement).toBe(screen.getByLabelText("Master password"));
  await waitFor(() => expect(gate()).toBe("needsSetup"));
  expect(backend.get("list_accounts")).toEqual([]);

  type("Master password", "correct horse battery");
  type("Confirm master password", "correct horse batterz");
  expect(errorOf("Confirm master password")).toBe("The passwords don't match.");
});

test("saves the account, shows the recovery codes, and leaves setup only on continue", async () => {
  backend.set("complete_setup", { recoveryCodes: codes, keyringSaved: true });
  renderPage();
  fillValid();
  fireEvent.click(screen.getByRole("button", { name: "Set up Zeni" }));

  const heading = await screen.findByRole("heading", { name: "Save your recovery codes" });
  expect(document.activeElement).toBe(heading);
  const [account] = backend.get("list_accounts") as Account[];
  expect(account).toEqual({ id: 1, name: "Checking", kind: "checking", owner: "sam", bankName: "Example Bank" });
  expect(await backend.handle("reveal_account_numbers", { request: { accountId: 1 } })).toEqual({
    accountNumber: "000123456789",
    routingNumber: "011000015",
  });
  expect(within(screen.getByRole("list", { name: "Recovery codes" })).getAllByRole("listitem")).toHaveLength(8);
  expect(screen.queryByText(/ask for your master password each time/)).toBeNull();

  // Setup unlocked the backend, but the codes stay until the user confirms saving them.
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(gate()).toBe("needsSetup");
  fireEvent.click(screen.getByRole("checkbox", { name: "I've saved these codes" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(gate()).toBe("unlocked"));
});

test("warns when the keyring didn't save the key", async () => {
  backend.set("complete_setup", { recoveryCodes: codes, keyringSaved: false });
  renderPage();
  fillValid();
  fireEvent.click(screen.getByRole("button", { name: "Set up Zeni" }));
  expect(await screen.findByText("Zeni will ask for your master password each time it starts.")).toBeTruthy();
});

test("marks Set up busy and ignores repeat presses", async () => {
  backend.on("complete_setup", never);
  renderPage();
  fillValid();
  fireEvent.click(screen.getByRole("button", { name: "Set up Zeni" }));
  const button = await screen.findByRole("button", { name: "Setting up…" });
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.hasAttribute("disabled")).toBe(false);
  fireEvent.click(button);
  expect(screen.getByRole("button", { name: "Setting up…" })).toBe(button);
});

test("shows a backend error", async () => {
  backend.fail("complete_setup", { kind: "Validation", message: "bankName must be 1..=100 chars" });
  renderPage();
  fillValid();
  fireEvent.click(screen.getByRole("button", { name: "Set up Zeni" }));
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText("Couldn't set up Zeni")).toBeTruthy();
  expect(within(alert).getByText("bankName must be 1..=100 chars")).toBeTruthy();
});
