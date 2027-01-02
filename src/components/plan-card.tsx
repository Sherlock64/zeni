import { AmountField } from "@/components/amount-field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { setPlannedAmount } from "@/lib/commands";
import { formatCents } from "@/lib/money";
import type { PlanCardProps } from "@/types/ui";

const wording = {
  savings: { title: "Savings", real: "Saved" },
  income: { title: "Income", real: "Received" },
};

export function PlanCard({ month, kind, plan }: PlanCardProps) {
  const { title, real } = wording[kind];
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card pt-4">
      <h3 className="px-6 font-semibold">{title}</h3>
      <Table aria-label={title} className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="pl-6">Owner</TableHead>
            <TableHead className="w-36 pr-5 text-right">Planned</TableHead>
            <TableHead className="w-44 pr-6 text-right">{real}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {plan.owners.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={3} className="py-2.5 pl-6 whitespace-normal text-muted-foreground">
                No account and no planned {kind}.
              </TableCell>
            </TableRow>
          )}
          {plan.owners.map(({ owner, plannedCents, realCents }) => (
            <TableRow key={owner} className="hover:bg-muted/30">
              <TableHead scope="row" className="h-auto py-2.5 pl-6 align-top leading-5 font-normal whitespace-normal wrap-anywhere">
                {owner}
              </TableHead>
              <TableCell className="py-1 align-top">
                <AmountField label={`Planned ${kind} for ${owner}`} cents={plannedCents} onSave={(amount) => setPlannedAmount({ month, owner, kind, amount })} />
              </TableCell>
              <TableCell className="py-2.5 pr-6 text-right align-top leading-5 font-medium tabular-nums">{formatCents(realCents)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
