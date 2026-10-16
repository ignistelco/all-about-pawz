"use client"

// ============================================================================
// Partner wizard shell — VENDORED TEMPORARY (Crew D, ship/onb-groomer).
//
// Crew A's shared shell (same path, same props) had not landed on
// ship/onb-core when this crew built, so this file implements the exact
// contract the task specifies — props {steps, current, onStep, children,
// saving, error} — so the parent merge with ship/onb-core resolves to a
// single shell: whichever version survives, every wizard keeps working
// because the props are identical.
//
// Renders: step rail (completed steps clickable via onStep), the current
// step's children, a saving indicator and an error banner. Navigation
// buttons live in the step bodies (each step validates itself before
// calling onStep forward); the shell owns only chrome.
// ============================================================================

import { Check, Loader2 } from "lucide-react"

export interface WizardStepDef {
  n: number
  title: string
  blurb?: string
}

export interface WizardShellProps {
  steps: WizardStepDef[]
  current: number
  onStep: (n: number) => void
  children: React.ReactNode
  saving?: boolean
  error?: string | null
}

export function WizardShell({ steps, current, onStep, children, saving, error }: WizardShellProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <ol className="space-y-1.5" aria-label="Application steps">
        {steps.map((s) => {
          const done = s.n < current
          const active = s.n === current
          return (
            <li key={s.n}>
              <button
                type="button"
                disabled={!done}
                onClick={() => done && onStep(s.n)}
                className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-2.5 text-left text-sm transition ${
                  active
                    ? "border-green-800 bg-green-50 font-bold text-stone-950"
                    : done
                      ? "border-stone-200 bg-white text-stone-800 hover:border-green-700"
                      : "border-stone-200 bg-stone-50 text-stone-500"
                }`}
                aria-current={active ? "step" : undefined}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${
                    done ? "bg-green-700 text-white" : active ? "bg-green-800 text-white" : "bg-stone-300 text-stone-600"
                  }`}
                >
                  {done ? <Check className="h-3 w-3" aria-hidden="true" /> : s.n}
                </span>
                <span>
                  <span className="block leading-tight">{s.title}</span>
                  {s.blurb ? <span className="mt-0.5 block text-xs font-normal leading-snug text-stone-500">{s.blurb}</span> : null}
                </span>
              </button>
            </li>
          )
        })}
      </ol>

      <div className="min-w-0 rounded-xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-xs font-bold uppercase tracking-wide text-stone-500">
            Step {current} of {steps.length}
          </p>
          {saving ? (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-500" role="status">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Saving…
            </p>
          ) : null}
        </div>
        {error ? (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800" role="alert">
            {error}
          </div>
        ) : null}
        {children}
      </div>
    </div>
  )
}
