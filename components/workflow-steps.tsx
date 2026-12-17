import { cn } from "@/lib/utils";

export function WorkflowSteps({ labels, current, choose, canAct = true }: {
  labels: readonly [string, string, string];
  current: number;
  choose?: (step: number) => void;
  canAct?: boolean;
}) {
  // Same look as the SME order progress chips: done steps green with a tick, the current one solid orange, later ones grey.
  return <ol aria-label="Workflow steps" className="mb-0 flex flex-wrap gap-1 pt-2 text-xs font-bold">
    {labels.map((label, index) => {
      const step = index + 1;
      const active = current === step;
      const done = step < current;
      const contents = <>{done ? "✓ " : ""}{label}</>;
      const style = cn("inline-flex items-center rounded-full px-3 py-1",
        done ? "bg-emerald-50 text-emerald-800" : active ? "bg-brand-500 text-white" : "bg-slate-100 text-slate-500");
      return <li key={label} aria-current={active ? "step" : undefined}>
        {choose ? <button type="button" className={style} disabled={step === 3 && !canAct} onClick={() => choose(step)}>{contents}</button> : <div className={style}>{contents}</div>}
      </li>;
    })}
  </ol>;
}
