import { savedSetting } from "@/hooks/saved-setting";

export const [setHoverExpand, useHoverExpand] = savedSetting("zeni.hoverExpand", (saved) => saved === "true");
