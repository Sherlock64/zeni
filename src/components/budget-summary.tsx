import { Card, CardContent } from "@/components/ui/card";
import { formatCents } from "@/lib/money";
import type { BudgetSummaryProps, SummaryAmountProps } from "@/types/ui";

function SummaryAmount({ label, cents, plannedCents }: SummaryAmountProps) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{formatCents(cents)}</span>
      {plannedCents !== undefined && <span className="text-sm text-muted-foreground tabular-nums">of {formatCents(plannedCents)} planned</span>}
    </div>
  );
}

export function BudgetSummary({ budget }: BudgetSummaryProps) {
  const shares = [
    { label: "Needs", percent: budget.split.needsPercent, goal: 50 },
    { label: "Wants", percent: budget.split.wantsPercent, goal: 30 },
    { label: "Savings", percent: budget.split.savingsPercent, goal: 20 },
  ];
  return (
    <Card>
      <CardContent className="flex flex-wrap justify-between gap-x-8 gap-y-5">
        <SummaryAmount label="Spent" cents={budget.spentCents} plannedCents={budget.plannedCents} />
        <SummaryAmount label="Saved" cents={budget.savings.realCents} plannedCents={budget.savings.plannedCents} />
        <SummaryAmount label="Income" cents={budget.income.realCents} plannedCents={budget.income.plannedCents} />
        <div role="group" aria-label="Planned split" className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">Planned split</span>
          <dl className="grid grid-cols-[repeat(3,auto)] gap-x-6 tabular-nums">
            {shares.map(({ label, percent, goal }) => (
              <div key={label} className="flex flex-col gap-1">
                <div className="flex items-baseline gap-2">
                  <dt className="text-sm">{label}</dt>
                  <dd className="text-2xl font-semibold">{percent}%</dd>
                </div>
                <dd className="text-sm text-muted-foreground">goal {goal}%</dd>
              </div>
            ))}
          </dl>
        </div>
        <SummaryAmount label="Unplanned" cents={budget.unplannedCents} />
      </CardContent>
    </Card>
  );
}
