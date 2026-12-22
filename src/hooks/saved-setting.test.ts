import { act, renderHook } from "@testing-library/react";
import { savedSetting } from "@/hooks/saved-setting";

test("keeps the choice for this run when it can't be saved", () => {
  const [save, useSetting] = savedSetting("zeni.test", (saved) => saved === "true");
  const { result } = renderHook(useSetting);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("storage is full");
  });

  act(() => save(true));
  expect(result.current).toBe(true);
  expect(localStorage.getItem("zeni.test")).toBeNull();
});
