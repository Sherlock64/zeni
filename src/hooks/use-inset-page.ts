import { savedSetting } from "@/hooks/saved-setting";

export const [setInsetPage, useInsetPage] = savedSetting("zeni.insetPage", (saved) => saved !== "false");
