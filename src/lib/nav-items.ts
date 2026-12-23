import { ArrowLeftRightIcon, LandmarkIcon, ListChecksIcon, ReceiptTextIcon, SettingsIcon, ShapesIcon, TagIcon } from "lucide-react";
import type { NavItem } from "@/types/ui";

export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/transactions", label: "Transactions", icon: ReceiptTextIcon },
  { to: "/review", label: "Review", icon: ListChecksIcon },
  { to: "/transfers", label: "Transfers", icon: ArrowLeftRightIcon },
  { to: "/nicknames", label: "Nicknames", icon: TagIcon },
  { to: "/categories", label: "Categories", icon: ShapesIcon },
  { to: "/accounts", label: "Accounts", icon: LandmarkIcon },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];
