import { savedSetting } from "@/hooks/saved-setting";
import type { SidebarPosition } from "@/types/ui";

export const [setSidebarPosition, useSidebarPosition] = savedSetting<SidebarPosition>("zeni.sidebarPosition", (saved) =>
  saved === "right" ? "right" : "left",
);
