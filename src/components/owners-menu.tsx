import { ChevronDownIcon, UsersIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { OwnersMenuProps } from "@/types/ui";

const keepOpen = (event: Event) => event.preventDefault();

export function OwnersMenu({ owners, ticked, onChange }: OwnersMenuProps) {
  const label = ticked.length > 0 ? ticked.join(", ") : "All owners";
  const toggle = (owner: string) => onChange(owners.filter((other) => (other === owner) !== ticked.includes(other)));
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-auto min-h-8 max-w-md py-1 shrink text-left whitespace-normal" aria-label={`Owners: ${label}`}>
          <UsersIcon aria-hidden="true" />
          <span className="min-w-0 wrap-anywhere">{label}</span>
          <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-80">
        <DropdownMenuCheckboxItem checked={ticked.length === 0} onCheckedChange={() => onChange([])} onSelect={keepOpen}>
          All owners
        </DropdownMenuCheckboxItem>
        {owners.map((owner) => (
          <DropdownMenuCheckboxItem key={owner} checked={ticked.includes(owner)} onCheckedChange={() => toggle(owner)} onSelect={keepOpen}>
            <span className="min-w-0 wrap-anywhere">{owner}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
