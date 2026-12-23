import { Link } from "@tanstack/react-router";
import { useLogoTarget } from "@/hooks/use-logo-target";
import { NAV_ITEMS } from "@/lib/nav-items";
import type { LogoLinkProps } from "@/types/ui";

export function ZeniLogo() {
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true" className="size-7">
      <path
        d="M34 12 L94 12 L124 64 L94 116 L34 116 L4 64 Z"
        className="fill-background stroke-primary"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <path d="M42 40 H86 V48 L54 84 H86 V92 H42 V84 L74 48 H42 Z" className="fill-primary" />
    </svg>
  );
}

export function LogoLink({ onClick, children }: LogoLinkProps) {
  const target = useLogoTarget();
  const page = NAV_ITEMS.find((item) => item.to === target)?.label;

  return (
    <Link
      to={target}
      aria-label={`Zeni, go to ${page}`}
      onClick={onClick}
      className="flex h-10 shrink-0 items-center gap-2 rounded-lg border border-transparent px-[calc(0.375rem-1px)] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ZeniLogo />
      {children}
    </Link>
  );
}
