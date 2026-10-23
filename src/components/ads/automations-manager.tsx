"use client";

import { useCallback, useEffect, useState } from "react";
import { DataTable, EmptyState, Button, FormField, StatusToggle } from "@/components/ads/ui";

// Automation rules (W6 Fan Marketing Automation / W7 Automated
// Promotional Suite) — real rules over ad_automations. A rule pairs a
// trigger document (metric + condition + threshold) with an action
// document (what happens: pause, notify, adjust budget). The active
// toggle is the operator control. Before this surface the rules pages
// rendered hardcoded cards and no rule could exist.

interface Automation {
  id: string;
  name: string;
  trigger_config: Record<string, unknown>;
  action_config: Record<string, unknown>;
  active: boolean;
  created_at: string;
}

const inputCls =
  "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";

export function describeTrigger(t: Record<string, unknown>): string {
  if (!t || Object.keys(t).length === 0) return "—";
  const metric = String(t.metric ?? "metric");
  const op = String(t.operator ?? ">");
  const value = String(t.value ?? "");
  return `When ${metric} ${op} ${value}`;
}
export function describeAction(a: Record<string, unknown>): string {
  if (!a || Object.keys(a).length === 0) return "—";
  const type = String(a.type ?? "action");
  if (type === "adjust_budget") return `Adjust budget by ${String(a.percent ?? "")}%`;
  if (type === "pause_campaign") return "Pause the campaign";
  if (type === "notify") return "Send a notification";
  if (type === "activate_promotion") return "Activate the linked promotion";
  return type.replace(/_/g, " ");
}

export function AutomationsManager({ promotional = false }: { promotional?: boolean }) {
  const [rules, setRules] = useState<Automation[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    name: "",
    metric: "spend",
    operator: ">",
    value: 100,
    action_type: promotional ? "activate_promotion" : "notify",
    percent: 10,
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ads/automations");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "load_failed");
      setRules(data.automations ?? []);
    } catch {
      setError("We couldn't load your automation rules.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/ads/automations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          trigger_config: { metric: form.metric, operator: form.operator, value: form.value },
          action_config:
            form.action_type === "adjust_budget"
              ? { type: form.action_type, percent: form.percent }
              : { type: form.action_type },
          active: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "create_failed");
      setNotice("Rule created and active.");
      setForm({ ...form, name: "" });
      load();
    } catch {
      setError("The rule couldn't be created.");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (rule: Automation) => {
    await fetch("/api/ads/automations", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: rule.id, active: !rule.active }),
    }).catch(() => undefined);
    load();
  };

  const remove = async (id: string) => {
    await fetch(`/api/ads/automations?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    load();
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-4 text-base font-semibold text-neutral-900">New rule</h2>
          <div className="space-y-4">
            <FormField label="Rule name">
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={promotional ? "Weekend wash special" : "Pause when spend spikes"} />
            </FormField>
            <div className="grid grid-cols-3 gap-2">
              <FormField label="Metric">
                <select className={inputCls} value={form.metric} onChange={(e) => setForm({ ...form, metric: e.target.value })}>
                  {["spend", "impressions", "clicks", "conversions", "ctr"].map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Is">
                <select className={inputCls} value={form.operator} onChange={(e) => setForm({ ...form, operator: e.target.value })}>
                  <option value=">">&gt;</option>
                  <option value="<">&lt;</option>
                  <option value=">=">&ge;</option>
                  <option value="<=">&le;</option>
                </select>
              </FormField>
              <FormField label="Value">
                <input className={inputCls} type="number" value={form.value} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} />
              </FormField>
            </div>
            <FormField label="Then">
              <select className={inputCls} value={form.action_type} onChange={(e) => setForm({ ...form, action_type: e.target.value })}>
                <option value="notify">Send a notification</option>
                <option value="pause_campaign">Pause the campaign</option>
                <option value="adjust_budget">Adjust budget by percent</option>
                <option value="activate_promotion">Activate the linked promotion</option>
              </select>
            </FormField>
            {form.action_type === "adjust_budget" && (
              <FormField label="Budget change (%)">
                <input className={inputCls} type="number" value={form.percent} onChange={(e) => setForm({ ...form, percent: Number(e.target.value) })} />
              </FormField>
            )}
            <Button onClick={create} disabled={saving || !form.name}>
              {saving ? "Creating…" : "Create rule"}
            </Button>
          </div>
        </div>
        <div>
          {rules.length === 0 ? (
            <EmptyState
              title="No automation rules yet"
              description="Rules watch your campaigns' real metrics and act when a trigger fires. Create the first one on the left."
            />
          ) : (
            <DataTable
              columns={[
                { key: "name", label: "Rule", render: (v: string) => <span className="font-medium text-neutral-900">{v}</span> },
                { key: "trigger_config", label: "Trigger", render: (v: Record<string, unknown>) => describeTrigger(v) },
                { key: "action_config", label: "Action", render: (v: Record<string, unknown>) => describeAction(v) },
                {
                  key: "active",
                  label: "Active",
                  render: (_: unknown, row: Automation) => <StatusToggle active={row.active} onToggle={() => toggle(row)} />,
                },
                {
                  key: "actions",
                  label: "",
                  render: (_: unknown, row: Automation) => (
                    <button className="text-xs font-medium text-red-500 hover:underline" onClick={() => remove(row.id)}>Delete</button>
                  ),
                },
              ]}
              data={rules}
            />
          )}
        </div>
      </div>
    </div>
  );
}
