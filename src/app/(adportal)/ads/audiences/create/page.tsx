"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader, FormField, Button } from "@/components/ads/ui";

// Create Audience (Z1) — writes a real ad_audiences row: name plus the
// targeting (locations / languages / devices / age / gender) that
// campaign creation merges into the ad group serve reads.

const inputCls = "w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900 focus:border-neutral-400 focus:outline-none";
const DEVICES = ["mobile", "tablet", "desktop"] as const;

export default function CreateAudiencePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [locations, setLocations] = useState("");
  const [languages, setLanguages] = useState("");
  const [devices, setDevices] = useState<Set<string>>(new Set());
  const [ageRange, setAgeRange] = useState("");
  const [gender, setGender] = useState("All");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toggleDevice = (d: string) => {
    const next = new Set(devices);
    next.has(d) ? next.delete(d) : next.add(d);
    setDevices(next);
  };

  const create = async () => {
    if (!name.trim()) {
      setError("Give the audience a name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/ads/audiences", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          targeting: {
            locations: locations.split(",").map((s) => s.trim()).filter(Boolean),
            languages: languages.split(",").map((s) => s.trim()).filter(Boolean),
            devices: [...devices],
            age_range: ageRange || undefined,
            gender: gender !== "All" ? gender : undefined,
          },
        }),
      });
      if (!res.ok) throw new Error("create_failed");
      router.push("/ads/audiences");
    } catch {
      setError("The audience couldn't be created — try again.");
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="Create Audience" description="Build a new reusable audience." />
      <div className="max-w-2xl rounded-xl border border-neutral-100 bg-white p-6">
        <div className="space-y-4">
          <FormField label="Audience name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tennessee pet owners" className={inputCls} />
          </FormField>
          <FormField label="Locations (US states, comma-separated)" description="Serve matches the viewer's state; leave empty for everywhere.">
            <input value={locations} onChange={(e) => setLocations(e.target.value)} placeholder="e.g. TN, MS, AR" className={inputCls} />
          </FormField>
          <FormField label="Languages (comma-separated)">
            <input value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="e.g. English, Spanish" className={inputCls} />
          </FormField>
          <FormField label="Devices">
            <div className="flex gap-4">
              {DEVICES.map((d) => (
                <label key={d} className="flex items-center gap-2 text-sm capitalize text-neutral-700">
                  <input type="checkbox" checked={devices.has(d)} onChange={() => toggleDevice(d)} className="h-4 w-4 rounded border-neutral-300" />
                  {d}
                </label>
              ))}
            </div>
          </FormField>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Age range">
              <select value={ageRange} onChange={(e) => setAgeRange(e.target.value)} className={inputCls}>
                <option value="">All ages</option><option>18–24</option><option>25–34</option><option>35–44</option><option>45–55</option><option>55+</option>
              </select>
            </FormField>
            <FormField label="Gender">
              <select value={gender} onChange={(e) => setGender(e.target.value)} className={inputCls}>
                <option>All</option><option>Male</option><option>Female</option><option>Non-binary</option>
              </select>
            </FormField>
          </div>
        </div>
        {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <Link href="/ads/audiences"><Button variant="secondary">Cancel</Button></Link>
          <Button onClick={create} disabled={saving}>{saving ? "Creating…" : "Create audience"}</Button>
        </div>
      </div>
    </div>
  );
}
