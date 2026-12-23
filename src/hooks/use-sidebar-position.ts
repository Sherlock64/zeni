import { savedSetting } from "@/hooks/saved-setting";
import type { SidebarPosition } from "@/types/ui";

export const SIDEBAR_POSITIONS: readonly SidebarPosition[] = ["left", "right", "top", "bottom"];

export const [setSidebarPosition, useSidebarPosition] = savedSetting<SidebarPosition>(
  "zeni.sidebarPosition",
  (saved) => SIDEBAR_POSITIONS.find((position) => position === saved) ?? "left",
);
