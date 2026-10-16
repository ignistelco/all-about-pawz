'use client'

// ============================================================================
// Partner wizard shell — the SHARED 10-step frame every partner onboarding
// audience (seller, vet, groomer) renders inside. Audience crews own the
// step bodies (children) and the step list; this shell owns only the
// chrome: the numbered progress rail, Back / Continue, the per-step error
// surface, and "Save & exit".
//
// Contract (other crews import this path — do not change the props):
//   steps:    { key: string; label: string }[] — the audience's steps, in
//             order. The wizard is designed for 10; the rail renders
//             whatever list it is given.
//   current:  1-based index of the active step (matches the persisted
//             current_step column: 1 = first step).
//   onStep:   (n: number) => void — 1-based navigation request. Fired
//             only for completed steps from the rail; Back/Continue use
//             onBack/onContinue when supplied and fall back to
//             onStep(current ± 1).
//   children: the active step's body.
//   saving?:  true while a save is in flight — disables navigation and
//             labels Continue "Saving…".
//   error?:   the active step's error message, shown in the error
//             surface above the step body. Null/empty hides it.
//
// Step states on the rail:
//   completed — index < current: numbered circle becomes a check, the
//               step is clickable (jump back to review/edit).
//   current   — highlighted in the portal orange; not clickable.
//   locked    — index > current: dimmed with a lock glyph, NOT
//               clickable — a later step unlocks only by completing the
//               steps before it, never by jumping.
//
// Portal design system: white surfaces, orange primary, neutral borders.
// No audience logic lives here — no step keys, labels, or field names
// are known to this file.
// ============================================================================

import type { ReactNode } from "react"
import { ArrowLeft, ArrowRight, Check, Lock } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export interface PartnerWizardStep {
  key: string
  label: string
}

export interface PartnerWizardShellProps {
  steps: PartnerWizardStep[]
  /** 1-based index of the active step. */
  current: number
  /** 1-based navigation request (rail jumps to completed steps). */
  onStep: (n: number) => void
  children: ReactNode
  saving?: boolean
  error?: string | null
  /** Optional explicit handlers; default to onStep(current ± 1). */
  onBack?: () => void
  onContinue?: () => void
  /** "Save & exit" affordance — the draft is already persisted by the
   *  audience's save path; this is the exit action itself. When absent,
   *  the affordance is not rendered. */
  onSaveExit?: () => void
  /** Label for the forward button on the final step (default "Continue"). */
  continueLabel?: string
}

export function PartnerWizardShell({
  steps,
  current,
  onStep,
  children,
  saving = false,
  error,
  onBack,
  onContinue,
  onSaveExit,
  continueLabel,
}: PartnerWizardShellProps) {
  const total = steps.length
  const clamped = Math.min(Math.max(current, 1), Math.max(total, 1))
  const isFirst = clamped <= 1
  const isLast = clamped >= total
  const percent = total > 0 ? Math.round((clamped / total) * 100) : 0

  const goBack = () => {
    if (saving || isFirst) return
    if (onBack) onBack()
    else onStep(clamped - 1)
  }
  const goContinue = () => {
    if (saving) return
    if (onContinue) onContinue()
    else if (!isLast) onStep(clamped + 1)
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        {/* ── Progress rail ─────────────────────────────────────────── */}
        <nav aria-label="Application steps" className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="mb-1 flex items-baseline justify-between px-2">
            <p className="text-sm font-semibold text-foreground">Your application</p>
            <p className="text-xs text-muted-foreground">
              Step {clamped} of {total}
            </p>
          </div>
          <div
            className="mx-2 mb-4 mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={clamped}
            aria-valuemin={1}
            aria-valuemax={total}
            aria-label={`Step ${clamped} of ${total}`}
          >
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
          </div>
          <ol className="space-y-1">
            {steps.map((step, i) => {
              const n = i + 1
              const state = n < clamped ? "completed" : n === clamped ? "current" : "locked"
              const body = (
                <>
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                      state === "current" && "border-primary bg-primary text-primary-foreground",
                      state === "completed" && "border-primary bg-primary/10 text-primary",
                      state === "locked" && "border-border bg-background text-muted-foreground",
                    )}
                    aria-hidden="true"
                  >
                    {state === "completed" ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : state === "locked" ? (
                      <Lock className="h-3 w-3" />
                    ) : (
                      n
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{step.label}</span>
                </>
              )
              const classes = cn(
                "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors",
                state === "current" && "bg-primary font-semibold text-primary-foreground [&_span:first-child]:border-primary-foreground/40 [&_span:first-child]:bg-primary-foreground/15 [&_span:first-child]:text-primary-foreground",
                state === "completed" && "text-foreground hover:bg-muted",
                state === "locked" && "cursor-not-allowed text-muted-foreground opacity-70",
              )
              return (
                <li key={step.key}>
                  {state === "completed" ? (
                    <button
                      type="button"
                      className={classes}
                      onClick={() => !saving && onStep(n)}
                      disabled={saving}
                      aria-label={`Go back to step ${n}: ${step.label} (completed)`}
                    >
                      {body}
                    </button>
                  ) : (
                    <div
                      className={classes}
                      aria-current={state === "current" ? "step" : undefined}
                      aria-disabled={state === "locked" || undefined}
                    >
                      {body}
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </nav>

        {/* ── Step body ─────────────────────────────────────────────── */}
        <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6" aria-live="polite">
          {error ? (
            <Alert variant="destructive" className="mb-5" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {children}

          <div className="mt-8 flex flex-wrap items-center gap-3 border-t pt-5">
            <Button type="button" variant="outline" onClick={goBack} disabled={saving || isFirst}>
              <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
              Back
            </Button>
            <Button type="button" onClick={goContinue} disabled={saving}>
              {saving ? "Saving…" : (continueLabel ?? (isLast ? "Review & submit" : "Continue"))}
              {!saving && !isLast ? <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /> : null}
            </Button>
            {onSaveExit ? (
              <button
                type="button"
                onClick={onSaveExit}
                disabled={saving}
                className="ml-auto text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline disabled:cursor-not-allowed disabled:opacity-50"
              >
                Save &amp; exit
              </button>
            ) : null}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Your progress is saved as you go — you can leave and pick up right where you stopped.
          </p>
        </section>
      </div>
    </div>
  )
}

export default PartnerWizardShell
