"use client"

// ONE generic renderer per §8 answer type — the wizard is config-driven;
// there are no per-type hand-coded forms. Vendor-hosted questions NEVER
// render raw inputs (spec §7): they render the vendor hosted field pattern.

import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { CheckCircle2, Clock, FileCheck2, Lock, Plus, ShieldCheck, Trash2, Upload } from "lucide-react"
import {
  allowedOptions, isVendorHosted, optionLabel, type OnboardingQuestion, type RepeatableField,
} from "./types"

export interface QuestionFieldProps {
  question: OnboardingQuestion
  value: unknown
  onCommit: (questionId: string, value: unknown) => void
  onUpload: (questionId: string, file: File) => Promise<string>
  onVerify: (channel: "email" | "phone", code?: string) => Promise<string>
  gateStatus?: string
  gateMessage?: string | null
  flagged?: boolean
  siblingValue?: unknown // value of question.repeatableFrom, when set
  verified?: boolean // U5/U6: channel already verified (from GET verification flags)
  verifyNote?: string | null
}

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const
const DAY_LABELS: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" }

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}
function asArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : []
}
function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.map(String) : []
}

export function QuestionField(props: QuestionFieldProps) {
  const { question: q, value, onCommit, flagged } = props
  const [local, setLocal] = useState<string | null>(null)

  const wrap = (inner: React.ReactNode, hint?: string) => (
    <div className={`space-y-2 rounded-lg ${flagged ? "bg-amber-50 p-3 ring-1 ring-amber-300" : ""}`}>
      <Label htmlFor={q.id} className="text-sm font-semibold text-stone-900">
        {q.label}
        {q.required ? <span className="text-primary"> *</span> : null}
      </Label>
      {flagged ? <p className="text-xs font-medium text-amber-800">Our team flagged this answer — please review and update it.</p> : null}
      {inner}
      {hint ?? q.helpText ? <p className="text-xs text-muted-foreground">{hint ?? q.helpText}</p> : null}
    </div>
  )

  // ---- Vendor hosted (ssn_or_ein / routing_number / bank_account / camera)
  if (isVendorHosted(q)) return wrap(<VendorHostedPanel {...props} />)

  // ---- Status-only types: the LMS / review / config live outside this form
  if (q.type === "course" || q.type === "assessment") return wrap(<StatusBlock {...props} kind={q.type} />)
  if (q.type === "config") return wrap(<StatusBlock {...props} kind="config" />)
  if (q.type === "review") return wrap(<ReviewBlock {...props} />)
  if (q.type === "trigger") {
    const rec = asRecord(value)
    return wrap(
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" onClick={() => onCommit(q.id, { requestedAt: new Date().toISOString() })}>
          {q.label}
        </Button>
        {rec.requestedAt ? <span className="text-sm text-emerald-700">Requested {new Date(String(rec.requestedAt)).toLocaleString()}</span> : null}
      </div>,
      "This runs a live system action; the result is confirmed by email.",
    )
  }

  switch (q.type) {
    case "select": {
      const opts = allowedOptions(q)
      return wrap(
        <Select value={typeof value === "string" ? value : ""} onValueChange={(v) => onCommit(q.id, v)}>
          <SelectTrigger id={q.id}><SelectValue placeholder="Select…" /></SelectTrigger>
          <SelectContent>
            {opts.map((o) => <SelectItem key={o} value={o}>{optionLabel(o)}</SelectItem>)}
          </SelectContent>
        </Select>,
      )
    }
    case "multi-select": {
      const opts = allowedOptions(q)
      const selected = asStringArray(value)
      const toggle = (o: string, on: boolean) =>
        onCommit(q.id, on ? [...selected, o] : selected.filter((s) => s !== o))
      return wrap(
        <div className={`grid grid-cols-2 gap-2 sm:grid-cols-3 ${opts.length > 12 ? "max-h-56 overflow-y-auto pr-1" : ""}`}>
          {opts.map((o) => (
            <label key={o} className="flex items-center gap-2 rounded-md border bg-white px-2.5 py-2 text-sm">
              <Checkbox checked={selected.includes(o)} onCheckedChange={(c) => toggle(o, c === true)} />
              <span>{optionLabel(o)}</span>
            </label>
          ))}
        </div>,
      )
    }
    case "checkbox":
      return wrap(
        <label className="flex items-start gap-2.5 text-sm leading-relaxed">
          <Checkbox className="mt-0.5" checked={value === true} onCheckedChange={(c) => onCommit(q.id, c === true)} />
          <span>I confirm and accept.</span>
        </label>,
      )
    case "toggle":
      return wrap(
        <div className="flex items-center gap-3">
          <Switch checked={value === true} onCheckedChange={(c) => onCommit(q.id, c)} />
          <span className="text-sm">{value === true ? "Yes" : "No"}</span>
        </div>,
      )
    case "e-sign":
    case "form":
      return wrap(<ESignField {...props} />)
    case "file":
      return wrap(<FileField {...props} />)
    case "address":
      return wrap(<AddressField {...props} />)
    case "repeatable":
      return wrap(<RepeatableFieldRenderer {...props} />)
    case "schedule":
      return wrap(<ScheduleField {...props} />)
    case "email":
    case "phone":
      return wrap(
        <div className="space-y-2">
          <Input
            id={q.id} type={q.type === "email" ? "email" : "tel"}
            value={local ?? (typeof value === "string" ? value : "")}
            onChange={(e) => setLocal(e.target.value)}
            onBlur={() => { if (local !== null) { onCommit(q.id, local); setLocal(null) } }}
            placeholder={q.type === "email" ? "you@example.com" : "+1 555 000 1234"}
          />
          {/* The code-verification row belongs ONLY to the account contact
              questions — the wizard passes `verified` for exactly those two.
              Any other email/phone answer (a practice's referral contacts,
              a business phone) never sends a code, and must not claim to. */}
          {props.verified !== undefined ? <VerifyRow {...props} /> : null}
        </div>,
      )
    case "password":
      return wrap(
        <Input id={q.id} type="password" autoComplete="new-password"
          value={local ?? ""} onChange={(e) => setLocal(e.target.value)}
          onBlur={() => { if (local) { onCommit(q.id, local); setLocal(null) } }}
          placeholder="At least 12 characters" />,
        "Use at least 12 characters with a mix of letters, numbers, and symbols.",
      )
    case "date":
      return wrap(
        <Input id={q.id} type="date" value={typeof value === "string" ? value : ""}
          onChange={(e) => onCommit(q.id, e.target.value)} />,
      )
    case "number":
    case "currency":
    case "percent": {
      const prefix = q.type === "currency" ? "$" : ""
      const suffix = q.type === "percent" ? "%" : ""
      return wrap(
        <div className="flex items-center gap-2">
          {prefix ? <span className="text-sm text-muted-foreground">{prefix}</span> : null}
          <Input id={q.id} type="number" inputMode="decimal"
            value={value === undefined || value === null ? "" : String(value)}
            onChange={(e) => onCommit(q.id, e.target.value === "" ? null : Number(e.target.value))} />
          {suffix ? <span className="text-sm text-muted-foreground">{suffix}</span> : null}
        </div>,
      )
    }
    case "url":
      return wrap(
        <Input id={q.id} type="url" placeholder="https://"
          value={local ?? (typeof value === "string" ? value : "")}
          onChange={(e) => setLocal(e.target.value)}
          onBlur={() => { if (local !== null) { onCommit(q.id, local); setLocal(null) } }} />,
      )
    case "dea":
    case "ncpdp":
    case "ein":
      return wrap(
        <Input id={q.id} className="font-mono"
          value={local ?? (typeof value === "string" ? value : "")}
          onChange={(e) => setLocal(e.target.value)}
          onBlur={() => { if (local !== null) { onCommit(q.id, local); setLocal(null) } }}
          placeholder={q.type === "dea" ? "9 characters" : q.type === "ncpdp" ? "7 digits" : "XX-XXXXXXX"} />,
        q.type === "dea" ? "Checked against the DEA registry." : q.type === "ncpdp" ? "Checked against the NCPDP registry." : "Checked with the IRS TIN match.",
      )
    case "text":
    default: {
      const long = /description|territory|basis/i.test(q.label)
      if (long) {
        return wrap(
          <Textarea id={q.id} rows={4}
            value={local ?? (typeof value === "string" ? value : "")}
            onChange={(e) => setLocal(e.target.value)}
            onBlur={() => { if (local !== null) { onCommit(q.id, local); setLocal(null) } }} />,
        )
      }
      return wrap(
        <Input id={q.id}
          value={local ?? (typeof value === "string" ? value : "")}
          onChange={(e) => setLocal(e.target.value)}
          onBlur={() => { if (local !== null) { onCommit(q.id, local); setLocal(null) } }} />,
      )
    }
  }
}

function VerifyRow({ question: q, onVerify, verified, verifyNote }: QuestionFieldProps) {
  const [code, setCode] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const channel = q.type === "phone" ? "phone" : "email"
  if (verified) {
    return <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Verified.</p>
  }
  const run = async () => {
    setBusy(true)
    try { setMsg(await onVerify(channel, code)) }
    catch (e) { setMsg(e instanceof Error ? e.message : "Verification failed") }
    finally { setBusy(false) }
  }
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-36" inputMode="numeric" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} />
        <Button type="button" size="sm" disabled={busy || code.length !== 6} onClick={run}>Verify</Button>
        {msg ? <span className="text-xs text-muted-foreground">{msg}</span> : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {verifyNote ?? "A code is sent automatically when you save this contact above (saving again sends a fresh code). Codes expire in 10 minutes."}
      </p>
    </div>
  )
}

function VendorHostedPanel({ question: q, gateStatus, value, onCommit }: QuestionFieldProps) {
  const pending = gateStatus === "pending_vendor" || !gateStatus || gateStatus === "pending" || gateStatus === "not_started"
  const recorded = value !== undefined && value !== null && value !== ""
  return (
    <Card className="border-dashed bg-muted p-4 shadow-none">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold">
            Secure verification <Lock className="h-3.5 w-3.5 text-muted-foreground" />
            <Badge variant="secondary">{pending ? "Pending provider" : gateStatus.replace(/_/g, " ")}</Badge>
          </p>
          {pending ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              This is collected by our verification provider through a secure hosted field — it is never
              typed into this site, and we never see or store the raw value. The verification provider is
              being connected: you&apos;ll be invited to complete this step securely, and your application
              keeps moving in the meantime.
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Complete this in the provider&apos;s secure hosted field using the invitation we sent you.
              We only receive the verification result.
            </p>
          )}
          {q.type === "repeatable" ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Each person listed for this step completes their own identity check (ID + liveness) through
              the provider — our team sends those invitations once the names are on file.
            </p>
          ) : null}
          {recorded ? (
            <p className="text-sm text-emerald-700">Recorded — this step is with the verification provider.</p>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={() => onCommit(q.id, { pendingVendor: true })}>
              Save &amp; continue — I&apos;ll complete this securely when invited
            </Button>
          )}
        </div>
      </div>
    </Card>
  )
}

function StatusBlock({ question: q, gateStatus, value }: QuestionFieldProps & { kind: string }) {
  const done = value !== undefined && value !== null && value !== ""
  const copy =
    q.type === "course"
      ? "Training is assigned after your agreements are signed. When this course is assigned, your launch link and completion status will appear here — there is nothing to upload."
      : q.type === "assessment"
        ? "The knowledge check opens after the required training is complete. Your pass/fail result will appear here."
        : "This is configured together with our team during setup; its status is shown here."
  return (
    <Card className="bg-muted p-4 shadow-none">
      <div className="flex items-start gap-3">
        {done || gateStatus === "passed" ? (
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        ) : (
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
        )}
        <div>
          <p className="text-sm font-semibold">{done || gateStatus === "passed" ? "Complete" : "Not yet available"}</p>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy}</p>
        </div>
      </div>
    </Card>
  )
}

function ReviewBlock(props: QuestionFieldProps) {
  const { question: q, value, onCommit } = props
  return (
    <div className="space-y-3">
      <StatusBlock {...props} kind="review" />
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox className="mt-0.5" checked={value === true || asRecord(value).approved === true}
          onCheckedChange={(c) => onCommit(q.id, { approved: c === true, reviewedAt: new Date().toISOString() })} />
        <span>I have reviewed this and approve it as shown. (To request edits instead, note them in any text answer above and our team will update the listing with you.)</span>
      </label>
    </div>
  )
}

function ESignField({ question: q, value, onCommit }: QuestionFieldProps) {
  const rec = asRecord(value)
  const [name, setName] = useState(typeof rec.signedName === "string" ? rec.signedName : "")
  const [attest, setAttest] = useState(rec.attested === true)
  if (rec.signedAt) {
    return (
      <p className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
        <FileCheck2 className="h-4 w-4" />
        Signed by {String(rec.signedName)} on {new Date(String(rec.signedAt)).toLocaleString()}
      </p>
    )
  }
  return (
    <div className="space-y-2 rounded-md border bg-white p-3">
      <Input placeholder="Type your full legal name to sign" value={name} onChange={(e) => setName(e.target.value)} />
      <label className="flex items-start gap-2.5 text-sm">
        <Checkbox className="mt-0.5" checked={attest} onCheckedChange={(c) => setAttest(c === true)} />
        <span>I agree this typed name is my electronic signature for this document.</span>
      </label>
      <Button type="button" size="sm" disabled={name.trim().length < 2 || !attest}
        onClick={() => onCommit(q.id, { signedName: name.trim(), signedAt: new Date().toISOString(), attested: true })}>
        Sign
      </Button>
    </div>
  )
}

function FileField({ question: q, value, onUpload }: QuestionFieldProps) {
  const rec = asRecord(value)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const ref = typeof rec.evidenceRef === "string" ? rec.evidenceRef : typeof value === "string" ? value : null
  return (
    <div className="space-y-2">
      {ref ? (
        <p className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <FileCheck2 className="h-4 w-4 shrink-0" />
          <span className="truncate">{typeof rec.fileName === "string" ? rec.fileName : "Document uploaded"} · ref {ref}</span>
        </p>
      ) : null}
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-medium hover:bg-muted">
        <Upload className="h-4 w-4" />
        {busy ? "Uploading…" : ref ? "Replace document" : "Upload document"}
        <input type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.csv"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            setBusy(true); setErr(null)
            try { await onUpload(q.id, f) } catch (err2) { setErr(err2 instanceof Error ? err2.message : "Upload failed") }
            finally { setBusy(false) }
          }} />
      </label>
      {err ? <p className="text-xs text-destructive">{err}</p> : null}
    </div>
  )
}

function AddressField({ question: q, value, onCommit }: QuestionFieldProps) {
  const rec = asRecord(value)
  const set = (k: string, v: string) => onCommit(q.id, { ...rec, [k]: v })
  const field = (k: string, label: string, className = "") => (
    <div className={className}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input value={typeof rec[k] === "string" ? String(rec[k]) : ""} onChange={(e) => set(k, e.target.value)} />
    </div>
  )
  return (
    <div className="grid grid-cols-2 gap-3">
      {field("line1", "Street address", "col-span-2")}
      {field("line2", "Apt / suite (optional)", "col-span-2")}
      {field("city", "City")}
      {field("state", "State")}
      {field("postalCode", "ZIP / postal code")}
      {field("country", "Country")}
    </div>
  )
}

export function defaultSubFields(q: OnboardingQuestion): RepeatableField[] {
  if (q.fields && q.fields.length > 0) return q.fields
  // Spec-shaped rows for the known repeatables (§11–§16 notes), used when
  // the API/config carries no explicit sub-field list.
  if (q.id === "BS9" || q.id === "BS10") {
    return [
      { id: "name", label: "Full legal name", type: "text", required: true },
      { id: "dob", label: "Date of birth", type: "date", required: true },
      { id: "address", label: "Home address", type: "address", required: true },
    ]
  }
  if (q.id === "M2") {
    return [
      { id: "name", label: "Product name", type: "text", required: true },
      { id: "category", label: "Category", type: "text" },
      { id: "gtin", label: "GTIN", type: "text" },
    ]
  }
  if (q.id === "M14") {
    return [
      { id: "material", label: "Material name", type: "text", required: true },
      { id: "classification", label: "DEA / EPA / state class", type: "text" },
    ]
  }
  if (q.id === "M12") return [{ id: "value", label: "Country of origin (ISO code)", type: "text", required: true }]
  if (q.id === "F11") return [{ id: "address", label: "Location address", type: "address", required: true }]
  if (q.id === "F15") return [{ id: "hours", label: "Operating hours", type: "schedule", required: true }]
  if (q.id === "F16") return [{ id: "date", label: "Blackout date", type: "date", required: true }]
  if (q.id === "F17") return [{ id: "acknowledged", label: "Branding compliance acknowledged", type: "checkbox", required: true }]
  if (q.id === "F13" || q.id === "F14") return [{ id: "note", label: "Upload this document in the matching document step for this location, or note its file name", type: "text" }]
  if (q.id === "GR22") return [{ id: "value", label: "City or ZIP code", type: "text", required: true }]
  if (/expir/i.test(q.label)) return [{ id: "value", label: q.label, type: "date", required: true }]
  if (/type/i.test(q.label)) return [{ id: "value", label: q.label, type: "select", allowedValues: ["full", "provisional", "temporary", "other"], required: true }]
  return [{ id: "value", label: q.rowLabel ?? "Entry", type: "text", required: q.required }]
}

function SubFieldInput({ field, value, onChange }: { field: RepeatableField; value: unknown; onChange: (v: unknown) => void }) {
  if (field.type === "address") {
    return <AddressField question={{ id: field.id, block: "", label: field.label, type: "address", gate: "" }} value={value} onCommit={(_, v) => onChange(v)} onUpload={async () => ""} onVerify={async () => ""} />
  }
  if (field.type === "schedule") {
    return <ScheduleField question={{ id: field.id, block: "", label: field.label, type: "schedule", gate: "" }} value={value} onCommit={(_, v) => onChange(v)} onUpload={async () => ""} onVerify={async () => ""} />
  }
  if (field.type === "checkbox") {
    return <Checkbox checked={value === true} onCheckedChange={(c) => onChange(c === true)} />
  }
  if (field.type === "select") {
    return (
      <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
        <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
        <SelectContent>{(field.allowedValues ?? []).map((o) => <SelectItem key={o} value={o}>{optionLabel(o)}</SelectItem>)}</SelectContent>
      </Select>
    )
  }
  if (field.type === "file") {
    return <span className="text-xs text-muted-foreground">Upload this document in the matching upload question for the row after saving.</span>
  }
  return (
    <Input type={field.type === "date" ? "date" : field.type === "number" || field.type === "currency" ? "number" : "text"}
      value={value === undefined || value === null ? "" : String(value)}
      onChange={(e) => onChange(field.type === "number" || field.type === "currency" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value)} />
  )
}

function RepeatableFieldRenderer(props: QuestionFieldProps) {
  const { question: q, value, onCommit, siblingValue } = props
  const fields = defaultSubFields(q)
  const rows = asArray(value)
  const keys = q.repeatableFrom ? asStringArray(siblingValue) : null

  const setRow = (idx: number, row: Record<string, unknown>) => {
    const next = [...rows]
    next[idx] = row
    onCommit(q.id, next)
  }

  if (keys) {
    // One row per sibling selection (e.g. per state chosen in V1).
    return (
      <div className="space-y-3">
        {keys.length === 0 ? <p className="text-sm text-muted-foreground">Answer the question above first — one row appears here for each item you pick there.</p> : null}
        {keys.map((k) => {
          const row = rows.find((r) => r.key === k) ?? { key: k }
          return (
            <div key={k} className="space-y-2 rounded-md border bg-white p-3">
              <p className="text-sm font-semibold">{optionLabel(k)}</p>
              {fields.map((f) => (
                <div key={f.id} className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{f.label}</Label>
                  <SubFieldInput field={f} value={row[f.id]} onChange={(v) => {
                    const updated = { ...row, [f.id]: v }
                    const others = rows.filter((r) => r.key !== k)
                    onCommit(q.id, [...others, updated])
                  }} />
                </div>
              ))}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {rows.map((row, i) => (
        <div key={i} className="space-y-2 rounded-md border bg-white p-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">{q.rowLabel ?? "Entry"} {i + 1}</p>
            <Button type="button" size="sm" variant="ghost" onClick={() => onCommit(q.id, rows.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" /> Remove
            </Button>
          </div>
          {fields.map((f) => (
            <div key={f.id} className="space-y-1">
              <Label className="text-xs text-muted-foreground">{f.label}{f.required ? " *" : ""}</Label>
              <SubFieldInput field={f} value={row[f.id]} onChange={(v) => setRow(i, { ...row, [f.id]: v })} />
            </div>
          ))}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onCommit(q.id, [...rows, {}])}>
        <Plus className="mr-1 h-4 w-4" /> Add {q.rowLabel ?? "entry"}
      </Button>
    </div>
  )
}

function ScheduleField({ question: q, value, onCommit }: QuestionFieldProps) {
  const rec = asRecord(value)
  const setDay = (day: string, patch: Record<string, unknown>) =>
    onCommit(q.id, { ...rec, [day]: { ...(asRecord(rec[day])), ...patch } })
  return (
    <div className="space-y-1.5">
      {DAYS.map((d) => {
        const day = asRecord(rec[d])
        const closed = day.closed === true
        return (
          <div key={d} className="flex flex-wrap items-center gap-2 rounded-md border bg-white px-3 py-2">
            <span className="w-24 text-sm font-medium">{DAY_LABELS[d]}</span>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Switch checked={!closed} onCheckedChange={(open) => setDay(d, { closed: !open })} /> Open
            </label>
            {!closed ? (
              <>
                <Input type="time" className="w-32" value={typeof day.open === "string" ? String(day.open) : "09:00"} onChange={(e) => setDay(d, { open: e.target.value })} />
                <span className="text-xs text-muted-foreground">to</span>
                <Input type="time" className="w-32" value={typeof day.close === "string" ? String(day.close) : "17:00"} onChange={(e) => setDay(d, { close: e.target.value })} />
              </>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

/**
 * ONE row of a repeatable question, as its own screen (the flow gives
 * every row its own step: per-state license rows keyed off the
 * licensed-states answer, and one screen per added entry for open
 * repeatables). Label-free — the wizard frames the screen. Commits the
 * question's whole array value, like RepeatableFieldRenderer does.
 */
export function RepeatableRowField({
  question: q, rows, rowKey, rowIndex, isLastRow, onCommit,
}: {
  question: OnboardingQuestion
  rows: Record<string, unknown>[]
  rowKey?: string
  rowIndex?: number
  isLastRow?: boolean
  onCommit: (questionId: string, value: unknown) => void
}) {
  const fields = defaultSubFields(q)

  if (rowKey !== undefined) {
    const row = rows.find((r) => r.key === rowKey) ?? { key: rowKey }
    return (
      <div className="space-y-3">
        <p className="text-base font-bold text-stone-950">{optionLabel(rowKey)}</p>
        {fields.map((f) => (
          <div key={f.id} className="space-y-1">
            <Label className="text-xs text-muted-foreground">{f.label}{f.required ? " *" : ""}</Label>
            <SubFieldInput field={f} value={row[f.id]} onChange={(v) => {
              const updated = { ...row, [f.id]: v }
              const others = rows.filter((r) => r.key !== rowKey)
              onCommit(q.id, [...others, updated])
            }} />
          </div>
        ))}
      </div>
    )
  }

  if (rowIndex === undefined || rowIndex < 0 || rows.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-stone-700">Nothing added yet — add your first entry to continue.</p>
        <Button type="button" size="sm" variant="outline" onClick={() => onCommit(q.id, [{}])}>
          <Plus className="mr-1 h-4 w-4" /> Add {q.rowLabel ?? "entry"}
        </Button>
      </div>
    )
  }

  const row = rows[rowIndex] ?? {}
  const setRow = (next: Record<string, unknown>) => {
    const copy = [...rows]
    copy[rowIndex] = next
    onCommit(q.id, copy)
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-base font-bold text-stone-950">{q.rowLabel ?? "Entry"} {rowIndex + 1}</p>
        <Button type="button" size="sm" variant="ghost" onClick={() => onCommit(q.id, rows.filter((_, j) => j !== rowIndex))}>
          <Trash2 className="h-4 w-4" /> Remove
        </Button>
      </div>
      {fields.map((f) => (
        <div key={f.id} className="space-y-1">
          <Label className="text-xs text-muted-foreground">{f.label}{f.required ? " *" : ""}</Label>
          <SubFieldInput field={f} value={row[f.id]} onChange={(v) => setRow({ ...row, [f.id]: v })} />
        </div>
      ))}
      {isLastRow ? (
        <Button type="button" size="sm" variant="outline" onClick={() => onCommit(q.id, [...rows, {}])}>
          <Plus className="mr-1 h-4 w-4" /> Add another {q.rowLabel ?? "entry"}
        </Button>
      ) : null}
    </div>
  )
}

/** A repeatable row is complete when every required sub-field is filled. */
export function repeatableRowComplete(q: OnboardingQuestion, row: Record<string, unknown> | undefined): boolean {
  if (!row) return false
  return defaultSubFields(q)
    .filter((f) => f.required)
    .every((f) => {
      const v = row[f.id]
      if (v === undefined || v === null || v === "") return false
      if (typeof v === "object") return Object.keys(v as object).length > 0
      return true
    })
}
