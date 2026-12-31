import { ArrowLeftRightIcon, LandmarkIcon, ListChecksIcon, ReceiptTextIcon, SettingsIcon, ShapesIcon, TagIcon, WalletIcon } from "lucide-react";
import type { NavItem, NavPage } from "@/types/ui";

export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/transactions", label: "Transactions", icon: ReceiptTextIcon },
  { to: "/budget", label: "Budget", icon: WalletIcon },
  { to: "/review", label: "Review", icon: ListChecksIcon },
  { to: "/transfers", label: "Transfers", icon: ArrowLeftRightIcon },
  { to: "/nicknames", label: "Nicknames", icon: TagIcon, WalletIcon },
  { to: "/categories", label: "Categories", icon: ShapesIcon },
  { to: "/accounts", label: "Accounts", icon: LandmarkIcon },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

export function navPages(items: readonly NavItem[], unreviewed: number): NavPage[] {
  return items.map((item) => {
    const count = item.to === "/review" && unreviewed > 0 ? unreviewed : null;
    return { ...item, count, name: count ? `${item.label}, ${count} unreviewed` : item.label };
  });
}
