import { cn } from "@/lib/utils";

export function WorkflowSteps({ labels, current, choose, canAct = true }: {
  labels: readonly [string, string, string];
  current: number;
  choose?: (step: number) => void;
  canAct?: boolean;
}) {
  return <ol aria-label="Workflow steps" className="my-3 flex flex-wrap gap-2">
    {labels.map((label, index) => {
      const step = index + 1;
      const active = current === step;
      const contents = <><span aria-hidden="true" className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-black", active ? "bg-brand-500 text-navy-950" : "bg-blue-50 text-navy-950")}>{step}</span><span>{label}</span></>;
      const style = cn("flex min-h-8 items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold", active ? "bg-orange-50 text-orange-900" : "text-slate-600");
      return <li key={label} aria-current={active ? "step" : undefined}>
        {choose ? <button type="button" className={style} disabled={step === 3 && !canAct} onClick={() => choose(step)}>{contents}</button> : <div className={style}>{contents}</div>}
      </li>;
    })}
  </ol>;
}
