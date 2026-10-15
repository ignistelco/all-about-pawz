'use client';

import { MessageSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface MessagesPayload {
  inbox: {
    id: string;
    subject: string | null;
    body: string;
    messageType: string | null;
    priority: string | null;
    isRead: boolean;
    sentAt: string | null;
  }[];
  conversations: {
    id: string;
    subject: string | null;
    conversationType: string | null;
    lastMessageAt: string | null;
    lastBody: string | null;
  }[];
}

export default function LearnMessagesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<MessagesPayload>('messages');
  const inbox = data?.inbox ?? [];
  const conversations = data?.conversations ?? [];
  const blocked = unauthorized || !!pageError || loading;

  return (
    <LearnSectionShell
      active="messages"
      title="Messages"
      intro="Messages from the school and your classroom conversations."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && inbox.length === 0 && conversations.length === 0 && (
        <LearnEmptyState icon={MessageSquare} title="No messages yet">
          Nothing here yet. School announcements and your classroom
          conversations will collect on this page.
        </LearnEmptyState>
      )}
      {!blocked && (inbox.length > 0 || conversations.length > 0) && (
        <div className="space-y-6">
          {inbox.length > 0 && (
            <section aria-label="School messages" className="space-y-2.5">
              <h2 className="text-[15px] font-semibold text-foreground">From the school</h2>
              {inbox.map((m) => (
                <article key={m.id} className="rounded-xl border bg-card p-5 shadow-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h3 className={cn('text-[14.5px] text-foreground', m.isRead ? 'font-medium' : 'font-semibold')}>
                      {m.subject || 'School message'}
                    </h3>
                    <span className="shrink-0 text-[11.5px] text-muted-foreground">
                      {prettyDateTime(m.sentAt) ?? ''}
                      {!m.isRead && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">New</span>}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">{m.body}</p>
                </article>
              ))}
            </section>
          )}
          {conversations.length > 0 && (
            <section aria-label="Conversations" className="space-y-2.5">
              <h2 className="text-[15px] font-semibold text-foreground">Conversations</h2>
              {conversations.map((c) => (
                <article key={c.id} className="rounded-xl border bg-card px-5 py-4 shadow-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h3 className="text-[14px] font-semibold text-foreground">
                      {c.subject || 'Conversation'}
                    </h3>
                    <span className="shrink-0 text-[11.5px] text-muted-foreground">
                      {prettyDateTime(c.lastMessageAt) ?? ''}
                    </span>
                  </div>
                  {c.lastBody && (
                    <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
                      {c.lastBody}
                    </p>
                  )}
                  <p className="mt-2 text-[12px] text-muted-foreground">
                    Continue the conversation inside your classroom.
                  </p>
                </article>
              ))}
            </section>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
