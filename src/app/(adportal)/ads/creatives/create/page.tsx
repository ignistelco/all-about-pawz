"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader, FormField, Button } from "@/components/ads/ui";
import { fetchCampaigns, type CampaignRow } from "@/components/ads/ads-data";

// Create Ad (Z4/Z7) — writes a real ad_creatives row on one of the
// account's campaigns: format, name, headline, body, CTA, image,
// companion image, audio, and destination. The drag-and-drop upload
// boxes that sat here collected nothing; serve renders creatives by
// URL, which is what this form binds. For audio/video creatives the
// companion image is the slot visual — now writable (it was dead in
// the schema: zero writers).

const inputCls = "w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";

export default function CreateCreativePage() {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [format, setFormat] = useState("display");
  const [name, setName] = useState("");
  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [cta, setCta] = useState("Learn More");
  const [imageUrl, setImageUrl] = useState("");
  const [companionImage, setCompanionImage] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchCampaigns()
      .then((rows) => {
        setCampaigns(rows);
        if (rows[0]) setCampaignId(rows[0].id);
      })
      .catch(() => setCampaigns([]));
  }, []);

  const create = async () => {
    if (!campaignId) {
      setError("Pick the campaign this creative belongs to — create a campaign first if you have none.");
      return;
    }
    if (!name.trim()) {
      setError("Give the creative a name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/ads/creatives", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          campaign_id: campaignId,
          // ad_creatives carries no name/format columns: the headline is
          // the creative's identity, and audio presence is the format.
          headline: headline.trim() || name.trim() || undefined,
          body: body.trim() || undefined,
          cta,
          image_url: imageUrl.trim() || undefined,
          companion_image: companionImage.trim() || undefined,
          audio_url: format === "audio" ? audioUrl.trim() || undefined : undefined,
          link_url: linkUrl.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error("create_failed");
      router.push("/ads/creatives/library");
    } catch {
      setError("The creative couldn't be saved — try again.");
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl p-6">
      <PageHeader
        title="Create Ad"
        description="Build a new ad creative for your campaigns."
        breadcrumbs={[{ label: "Creatives", href: "/ads/creatives" }, { label: "Create" }]}
      />

      <div className="space-y-6">
        <div className="rounded-xl border border-neutral-100 bg-white p-6">
          <h2 className="text-lg font-semibold text-neutral-900 mb-4">Format</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              { id: "display", label: "Display Ad", desc: "Image with headline and CTA — serves in the shop slots" },
              { id: "video", label: "Video Ad", desc: "Video creative with a companion image for the slot" },
              { id: "audio", label: "Audio Ad", desc: "Audio creative with a companion image for the slot" },
            ].map((t) => (
              <button key={t.id} onClick={() => setFormat(t.id)} className={`rounded-xl border-2 p-5 text-left ${format === t.id ? "border-neutral-900 bg-neutral-50" : "border-neutral-100"}`}>
                <h3 className="text-sm font-semibold text-neutral-900">{t.label}</h3>
                <p className="mt-1 text-xs text-neutral-500">{t.desc}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-neutral-100 bg-white p-6 space-y-5">
          <FormField label="Campaign">
            <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className={inputCls}>
              {campaigns.length === 0 && <option value="">No campaigns yet</option>}
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Ad Name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Summer Promo Display" className={inputCls} />
          </FormField>
          <FormField label="Headline">
            <input value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="What the viewer reads first" className={inputCls} />
          </FormField>
          <FormField label="Body">
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Supporting copy" className={inputCls} />
          </FormField>
          {format === "audio" && (
            <FormField label="Audio URL" description="MP3 or WAV hosted at a public URL.">
              <input value={audioUrl} onChange={(e) => setAudioUrl(e.target.value)} placeholder="https://…" className={inputCls} />
            </FormField>
          )}
          {format !== "audio" && (
            <FormField label={format === "video" ? "Video / image URL" : "Image URL"} description="The media the shop ad slot renders.">
              <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…" className={inputCls} />
            </FormField>
          )}
          <FormField label="Companion Image URL (optional)" description="Shown alongside audio/video creatives in the slot.">
            <input value={companionImage} onChange={(e) => setCompanionImage(e.target.value)} placeholder="https://…" className={inputCls} />
          </FormField>
          <FormField label="Call-to-Action">
            <select value={cta} onChange={(e) => setCta(e.target.value)} className={inputCls}>
              {["Learn More", "Shop Now", "Book Now", "Sign Up", "Get Offer", "Download"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </FormField>
          <FormField label="Destination URL">
            <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://…" className={inputCls} />
          </FormField>
        </div>

        <div className="rounded-xl border border-neutral-100 bg-neutral-50 p-6 text-center">
          <p className="text-sm text-neutral-500 mb-3">Ad Preview</p>
          <div className="mx-auto max-w-sm rounded-lg border border-neutral-200 bg-white p-4">
            <div className="h-20 rounded bg-neutral-100 flex items-center justify-center overflow-hidden text-xs text-neutral-400">
              {companionImage || imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={companionImage || imageUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                format === "audio" ? "Audio" : format === "video" ? "Video" : "Display"
              )}
            </div>
            <p className="mt-2 text-sm font-medium text-neutral-900">{headline || name || "Your Ad"}</p>
            <p className="text-xs text-neutral-500">{cta}{linkUrl ? ` → ${linkUrl}` : ""}</p>
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-3">
          <Link href="/ads/creatives/library"><Button variant="secondary">Cancel</Button></Link>
          <Button onClick={create} disabled={saving}>{saving ? "Saving…" : "Create Ad"}</Button>
        </div>
      </div>
    </div>
  );
}
