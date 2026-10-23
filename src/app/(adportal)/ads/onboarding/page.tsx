"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, FormField } from "@/components/ads/ui";

const steps = ["Intent", "Organization", "Business Info", "Account", "Verification", "Invite Members"];

/**
 * Ad Center setup wizard. The finish step is REAL (front-doors fix,
 * 2026-10-23): it provisions the advertiser's organization + ad account
 * through GET /api/ads/account (ensureDeveloperContext + ensureAdAccount
 * create the rows on first read) and applies the name entered here via
 * PATCH /api/ads/account. Before this fix the wizard collected nothing
 * and its final button simply navigated to /ads — a door that filed
 * nothing. Team invites live on the real team surface
 * (/ads/settings/team), so the last step points there instead of
 * collecting emails into the void.
 */
export default function Onboarding() {
  const [step, setStep] = useState(0);
  const router = useRouter();
  const [intent, setIntent] = useState("");
  const [orgType, setOrgType] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [accountName, setAccountName] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);

  async function finish() {
    if (finishing) return;
    setFinishing(true);
    setFinishError(null);
    try {
      // Provision the organization + ad account (created on first read).
      const res = await fetch("/api/ads/account");
      if (!res.ok) throw new Error("provision_failed");
      // Apply the name the advertiser chose here (account name wins;
      // the business name is the fallback).
      const name = (accountName || businessName).trim();
      if (name) {
        const patch = await fetch("/api/ads/account", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        if (!patch.ok) throw new Error("rename_failed");
      }
    } catch {
      setFinishError(
        "We could not finish setting up your ad account. Please try again — nothing was lost.",
      );
      setFinishing(false);
      return;
    }
    router.push("/ads");
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-8 text-center">
        <img src="/icons/icon-512.png" alt="All About Pawz" className="mx-auto h-12 w-12 rounded-full object-contain" />
        <h1 className="mt-4 text-2xl font-bold text-neutral-900">Set up your Ad Center</h1>
        <p className="mt-1 text-sm text-neutral-500">Step {step + 1} of {steps.length}</p>
      </div>

      <div className="mb-8 flex gap-1">
        {steps.map((_, i) => (
          <div key={i} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-neutral-900" : "bg-neutral-200"}`} />
        ))}
      </div>

      {step === 0 && (
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 mb-4">What do you want to do?</h2>
          <div className="space-y-3">
            {["Promote my pet business", "Grow my brand", "Reach local pet parents"].map((opt) => (
              <button key={opt} onClick={() => setIntent(opt)} className={`w-full rounded-xl border p-4 text-left text-sm transition-colors ${intent === opt ? "border-neutral-900 bg-neutral-50 font-medium" : "border-neutral-200 hover:border-neutral-300"}`}>{opt}</button>
            ))}
          </div>
        </div>
      )}

      {step === 1 && (
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 mb-4">Organization type</h2>
          <div className="space-y-3">
            {["Advertiser", "Agency"].map((opt) => (
              <button key={opt} onClick={() => setOrgType(opt)} className={`w-full rounded-xl border p-4 text-left text-sm transition-colors ${orgType === opt ? "border-neutral-900 bg-neutral-50 font-medium" : "border-neutral-200 hover:border-neutral-300"}`}>{opt}</button>
            ))}
          </div>
        </div>
      )}

      {step === 2 && (
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 mb-4">Business information</h2>
          <div className="space-y-4">
            <FormField label="Business name"><input value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Your business name" className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900" /></FormField>
            <FormField label="Industry"><select className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900"><option>Pet retail &amp; products</option><option>Grooming &amp; boarding</option><option>Veterinary &amp; wellness</option><option>Pet services</option><option>Other</option></select></FormField>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Country"><input defaultValue="United States" className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900" /></FormField>
              <FormField label="Website"><input placeholder="https://..." className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900" /></FormField>
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 mb-4">Advertiser account</h2>
          <div className="space-y-4">
            <FormField label="Account name"><input value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder={businessName || "Account name"} className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900" /></FormField>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Time zone"><select className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900"><option>America/Chicago</option><option>America/New_York</option><option>America/Los_Angeles</option></select></FormField>
              <FormField label="Currency"><select className="w-full rounded-lg border border-neutral-200 px-3 py-2.5 text-sm text-neutral-900"><option>USD</option><option>EUR</option><option>GBP</option></select></FormField>
            </div>
          </div>
        </div>
      )}

      {step === 4 && (
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 mb-4">Business verification</h2>
          <p className="text-sm text-neutral-500 mb-4">Verification enables full ad delivery and payment features. You can complete it from your account page right after setup.</p>
          <div className="space-y-3">
            {["Business verification", "Ad delivery eligibility", "Billing & payments eligibility", "Analytics access"].map((item) => (
              <div key={item} className="rounded-xl border border-neutral-200 p-4"><h3 className="text-sm font-medium text-neutral-900">{item}</h3></div>
            ))}
          </div>
        </div>
      )}

      {step === 5 && (
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 mb-4">Invite team members</h2>
          <p className="text-sm text-neutral-500 mb-4">
            Team access is managed from your account&apos;s team settings — invite members and
            assign roles there as soon as your account is created.
          </p>
          <div className="rounded-xl border border-neutral-200 p-4">
            <h3 className="text-sm font-medium text-neutral-900">After setup</h3>
            <p className="mt-1 text-sm text-neutral-500">
              Open <span className="font-medium text-neutral-700">Settings → Team</span> in the Ad
              Center to invite members and manage their roles.
            </p>
          </div>
          {finishError ? (
            <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {finishError}
            </p>
          ) : null}
        </div>
      )}

      <div className="mt-8 flex items-center justify-between">
        <button onClick={() => step > 0 && setStep(step - 1)} className={`text-sm font-medium ${step > 0 ? "text-neutral-700" : "text-neutral-300"}`} disabled={step === 0}>Back</button>
        {step < steps.length - 1 ? (
          <Button onClick={() => setStep(step + 1)}>Continue</Button>
        ) : (
          <Button onClick={finish} disabled={finishing}>{finishing ? "Setting up…" : "Go to Ad Center"}</Button>
        )}
      </div>
    </div>
  );
}
