import type { SettingId, SettingsSearch, SettingsTab } from "@/types/ui";

export const SETTINGS_TABS: { id: SettingsTab; label: string; settings: SettingId[] }[] = [
  { id: "appearance", label: "Appearance", settings: ["text-size"] },
  { id: "data", label: "Data", settings: ["backups", "csv-layouts", "transfers", "nicknames"] },
  { id: "ai", label: "AI", settings: ["ollama", "model-builds"] },
  { id: "security", label: "Security", settings: ["security"] },
  { id: "system", label: "System", settings: ["system"] },
];

export function settingsSearch(search: Record<string, unknown>): SettingsSearch {
  return {
    tab: SETTINGS_TABS.find((tab) => tab.id === search.tab)?.id,
    setting: SETTINGS_TABS.flatMap((tab) => tab.settings).find((setting) => setting === search.setting),
  };
}
