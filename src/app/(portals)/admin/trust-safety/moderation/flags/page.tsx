import Link from 'next/link';
import { ArrowLeft, Flag, Bot } from 'lucide-react';

// ---------------------------------------------------------------------------
// Content moderation — Flags & AI review (Admin tree F5).
//
// HONEST STATE, by design: these two leaves have no store to queue from,
// and this page says so instead of fabricating one.
//   * Message flag review — verified 2026-10-14 against the live schema:
//     the message store (crm_messages) carries no flag, moderation, or
//     report column, and no table in the schema holds message flags.
//     Until a flag store exists and the message surfaces write to it,
//     there is nothing truthful to list here.
//   * AI content review — the ai_* tables (models, prompts, evals,
//     incidents, invocations) hold no link to listings, reviews, or
//     forum content, and no AI review pass writes moderation verdicts
//     anywhere. Nothing to queue.
// Both gaps are named in the module report as proposals for Sunny:
//   1. a message_flags store (message id, reporter, reason, status)
//      written by flag actions in the customer/seller message surfaces;
//   2. an AI review job whose verdicts land in a moderation store this
//      desk can queue, alongside the manual queues.
// ---------------------------------------------------------------------------

export default function FlagsAiReviewPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <Link href="/admin/trust-safety/moderation" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground mb-2">
          <ArrowLeft className="size-3.5" /> Content Moderation
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
          <Flag className="size-6" /> Flags & AI Review
        </h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Two moderation leaves whose data stores do not exist yet. They are shown honestly rather
          than as empty queues pretending to work.
        </p>
      </div>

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

        <div className="bg-card border border-border rounded-xl p-6">
          <div className="flex items-center justify-between">
            <Bot className="size-5 text-muted-foreground" />
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[11px] font-semibold">
              No AI moderation link exists
            </span>
          </div>
          <h2 className="text-[15px] font-semibold mt-3">AI content review</h2>
          <p className="text-[13px] text-muted-foreground mt-2">
            AI Ops tracks models, prompts, evals, and incidents — none of it reads or scores listings,
            reviews, or forum posts, and no AI verdict lands in a moderation store. Until an AI review
            pass exists, content decisions stay with the manual queues on this desk.
          </p>
        </div>
      </div>
    </div>
  );
}
