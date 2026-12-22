import { savedSetting } from "@/hooks/saved-setting";
import { NAV_ITEMS } from "@/lib/nav-items";
import type { PagePath } from "@/types/ui";

export const [setLogoTarget, useLogoTarget] = savedSetting<PagePath>(
  "zeni.logoTarget",
  (saved) => NAV_ITEMS.find((item) => item.to === saved)?.to ?? "/transactions",
);
