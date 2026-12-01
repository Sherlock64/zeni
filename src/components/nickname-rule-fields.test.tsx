import { act, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { NicknameRuleFields, RuleMatchCount } from "@/components/nickname-rule-fields";
import { backend, renderWithClient } from "@/test-setup";
import type { RuleInput } from "@/types/bindings/RuleInput";

afterEach(() => vi.useRealTimers());

function Harness({ error }: { error?: string }) {
  const [rule, setRule] = useState<RuleInput>({ mode: "contains", field: "description", pattern: "" });
  return <NicknameRuleFields value={rule} onChange={setRule} error={error} />;
}
const renderFields = (error?: string) => renderWithClient(<Harness error={error} />);

test("counts only once typing pauses, and not for a blank pattern", async () => {
  vi.useFakeTimers();
  // Answers with the pattern's length, so the count shows which pattern was counted.
  backend.on("count_rule_matches", (rule: RuleInput) => rule.pattern.length);
  renderFields();
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(screen.queryByText(/Matches/)).toBeNull();

  fireEvent.change(screen.getByLabelText("Pattern"), { target: { value: "cof" } });
  await act(() => vi.advanceTimersByTimeAsync(100));
  fireEvent.change(screen.getByLabelText("Pattern"), { target: { value: "coffee" } });
  await act(() => vi.advanceTimersByTimeAsync(299));
  expect(screen.queryByText(/Matches/)).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(1));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText("Matches 6 transactions")).toBeTruthy();
});

test("an error from the caller shows on the pattern field", () => {
  renderFields("That nickname already has this rule.");
  expect(screen.getByText("That nickname already has this rule.")).toBeTruthy();
  expect(screen.getByLabelText("Pattern").getAttribute("aria-invalid")).toBe("true");
});

test("an invalid regex shows on the pattern field and hides the count", async () => {
  backend.fail("count_rule_matches", { kind: "Validation", message: "That regex isn't valid: unclosed group" });
  renderFields();
  fireEvent.change(screen.getByLabelText("Pattern"), { target: { value: "(a" } });
  expect(await screen.findByText("That regex isn't valid: unclosed group", {}, { timeout: 2000 })).toBeTruthy();
  expect(screen.queryByText(/Matches|Counting/)).toBeNull();
});

test("RuleMatchCount alone shows the count for a rule", async () => {
  backend.set("count_rule_matches", 1);
  renderWithClient(<RuleMatchCount rule={{ mode: "exact", field: "memo", pattern: "rent" }} />);
  expect(await screen.findByText("Matches 1 transaction")).toBeTruthy();
});
