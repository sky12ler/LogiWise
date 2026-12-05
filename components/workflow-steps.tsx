import { cn } from "@/lib/utils";

export function WorkflowSteps({ labels, current, choose, canAct = true }: {
  labels: readonly [string, string, string];
  current: number;
  choose?: (step: number) => void;
  canAct?: boolean;
}) {
  return <ol aria-label="Workflow steps" className="grid grid-cols-3 divide-x divide-blue-100 overflow-hidden rounded-xl border border-blue-100 bg-white">
    {labels.map((label, index) => {
      const step = index + 1;
      const active = current === step;
      const contents = <><span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-black", active ? "bg-brand-500 text-white" : "bg-blue-50 text-navy-950")}>{step}</span><span>{label}</span></>;
      const style = cn("flex min-h-16 w-full flex-col items-center justify-center gap-2 px-2 py-2.5 text-center text-xs font-bold sm:flex-row sm:text-sm", active ? "bg-orange-50 text-orange-900" : "text-slate-700");
      return <li key={label} aria-current={active ? "step" : undefined}>
        {choose ? <button type="button" className={style} disabled={step === 3 && !canAct} onClick={() => choose(step)}>{contents}</button> : <div className={style}>{contents}</div>}
      </li>;
    })}
  </ol>;
}
