import { savedSetting } from "@/hooks/saved-setting";

export const MAX_NAV_PANE_REM = 16;

export const [setNavPaneWidth, useNavPaneWidth] = savedSetting("zeni.navPaneWidth", (saved) => {
  const rem = Number(saved);
  return rem > 0 && rem <= MAX_NAV_PANE_REM ? rem : MAX_NAV_PANE_REM;
});
