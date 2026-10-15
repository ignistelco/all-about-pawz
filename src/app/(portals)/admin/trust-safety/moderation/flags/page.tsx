import Link from 'next/link';
import { ArrowLeft, ArrowRight, Flag, Bot } from 'lucide-react';
import TrustSafetyNav from '@/components/admin/TrustSafetyNav';

// ---------------------------------------------------------------------------
// Content moderation — Message flag review (Admin tree F5).
//
// HONEST STATE, by design: this leaf has no store to queue from, and
// this page says so instead of fabricating one.
//   * Message flag review — verified 2026-10-14 against the live schema:
//     the message store (crm_messages) carries no flag, moderation, or
//     report column, and no table in the schema holds message flags.
//     Until a flag store exists and the message surfaces write to it,
//     there is nothing truthful to list here.
// The leaf's sibling — AI content review — is no longer in this state:
// the review_moderation producer pass exists and its queue is its own
// face (linked below), so it left this page.
// ---------------------------------------------------------------------------

export default function MessageFlagsPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <Link href="/admin/trust-safety/moderation" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground mb-2">
          <ArrowLeft className="size-3.5" /> Content Moderation
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Flag className="size-6" /> Message Flag Review
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Flagged customer and seller messages would queue here. The flagging store does not exist
          yet, and this page says so rather than pretending to work.
        </p>
      </div>

      <TrustSafetyNav />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-xl p-6">
          <div className="flex items-center justify-between">
            <Flag className="size-5 text-muted-foreground" />
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[11px] font-semibold">
              No flagging store is wired
            </span>
          </div>
          <h2 className="text-[15px] font-semibold mt-3">Message flag review</h2>
          <p className="text-[13px] text-muted-foreground mt-2">
            Customers and sellers cannot flag a message today, and the message store carries no flag
            or report field — so there are no flagged messages to review. Wiring this leaf needs a
            flag store written by the message surfaces first; the queue then belongs on this page.
          </p>
        </div>

        <Link
          href="/admin/trust-safety/moderation/ai-review"
          className="block bg-card border border-border rounded-xl p-6 hover:border-foreground/30 transition-colors group"
        >
          <div className="flex items-center justify-between">
            <Bot className="size-5 text-muted-foreground" />
            <ArrowRight className="size-4 text-muted-foreground/40 group-hover:text-foreground group-hover:translate-x-0.5 transition-all" />
          </div>
          <h2 className="text-[15px] font-semibold mt-3">AI content review</h2>
          <p className="text-[13px] text-muted-foreground mt-2">
            The review_moderation function now has its producer pass and its own queue face —
            proposals over pending reviews, decided by this desk. Open the AI review queue.
          </p>
        </Link>
      </div>
    </div>
  );
}
