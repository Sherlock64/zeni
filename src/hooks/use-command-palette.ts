import { savedSetting } from "@/hooks/saved-setting";

export const [setCommandPalette, useCommandPalette] = savedSetting("zeni.commandPalette", (saved) => saved !== "false");
