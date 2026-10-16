'use client';
// Vendored wizard shell — Crew A's shared shell contract
// (src/components/partners/wizard-shell.tsx, props {steps, current,
// onStep, children, saving, error}) was NOT present in this tree
// (ship/onb-core still at base 5bf6ed4 when Crew C started), so this is a
// temporary vendor with the exact same props; the parent merge of
// ship/onb-core replaces it with Crew A's identical-contract version.
import { CheckCircle2, Circle, Loader2 } from 'lucide-react';
export interface WizardStepDef { id: string; label: string; }
export function WizardShell({ steps, current, onStep, children, saving, error }: {
  steps: WizardStepDef[]; current: number; onStep: (n: number) => void;
  children: React.ReactNode; saving?: boolean; error?: string | null;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl p-6 space-y-6">
      <ol className="flex flex-wrap gap-x-3 gap-y-2">
        {steps.map((s, i) => {
          const n = i + 1; const done = n < current; const active = n === current;
          return (
            <li key={s.id}>
              <button type="button" onClick={() => onStep(n)} disabled={saving}
                className={`flex items-center gap-1.5 text-sm cursor-pointer disabled:opacity-50 ${active ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
                {done ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className={`size-4 ${active ? 'text-foreground' : ''}`} />}
                {n}. {s.label}
              </button>
            </li>);
        })}
      </ol>
      {error && <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
      {saving && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Saving…</p>}
      <div className="rounded-lg border bg-card p-5">{children}</div>
    </div>);
}
