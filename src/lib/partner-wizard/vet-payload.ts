/** Placement states from a step payload value (CSV string or array). */
export function stateCodesFromSteps(v: unknown): string[] {
  const raw = Array.isArray(v) ? v.join(",") : String(v ?? "")
  const out: string[] = []
  for (const p of raw.split(/[,\s]+/)) { const c = p.trim().toUpperCase(); if (/^[A-Z]{2}$/.test(c) && !out.includes(c)) out.push(c) }
  return out
}
