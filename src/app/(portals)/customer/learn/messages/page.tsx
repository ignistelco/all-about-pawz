'use client';

// ============================================================================
// Learn Messages (Customer Portal Tree §6.16.9) — the full messaging
// surface over lms.in_app_messages + lms.conversations /
// lms.conversation_messages: folder tabs (Inbox / Sent / Archived),
// conversation list with participants and unread counts, an in-place
// thread view with replies, message search, and compose to real
// contacts (course instructors, cohort peers, existing partners).
// Nothing here dead-ends: every conversation opens its thread, every
// reply writes to the same store the sender reads. Empty folders
// render honest empty states.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  ArrowLeft,
  Inbox,
  MessageSquare,
  PenLine,
  Search,
  Send,
  SendHorizonal,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  prettyDateTime,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface Participant {
  userId: string;
  name: string | null;
  role: string | null;
  isSelf: boolean;
}

interface Conversation {
  id: string;
  subject: string | null;
  conversationType: string | null;
  courseTitle: string | null;
  lastMessageAt: string | null;
  lastBody: string | null;
  unreadCount: number;
  participants: Participant[];
}

interface InboxMessage {
  id: string;
  subject: string | null;
  body: string;
  messageType: string | null;
  senderName: string | null;
  isRead: boolean;
  sentAt: string | null;
}

interface SentItem {
  id: string;
  kind: 'conversation_message' | 'in_app';
  conversationId: string | null;
  conversationTitle: string | null;
  body: string;
  sentAt: string | null;
}

interface Contact {
  userId: string;
  name: string | null;
  context: string | null;
}

interface SearchMatch {
  id: string;
  conversationId: string;
  conversationTitle: string | null;
  body: string;
  senderName: string | null;
  isSelf: boolean;
  createdAt: string | null;
}

interface MessagesPayload {
  inbox: InboxMessage[];
  conversations: Conversation[];
  archivedConversations: Conversation[];
  sent: SentItem[];
  contacts: Contact[];
  searchMatches: SearchMatch[];
  contactFiles?: Record<string, { fileName: string; sharedAt: string | null }[]>;
}

interface ThreadMessage {
  id: string;
  senderId: string;
  senderName: string | null;
  isSelf: boolean;
  body: string;
  createdAt: string | null;
}

interface Thread {
  id: string;
  subject: string | null;
  conversationType: string | null;
  courseTitle: string | null;
  messages: ThreadMessage[];
}

type Folder = 'inbox' | 'sent' | 'archived';

export default function LearnMessagesPage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<MessagesPayload>('messages');
  const [folder, setFolder] = useState<Folder>('inbox');
  const [category, setCategory] = useState<string>('all');
  const replyBoxRef = useRef<HTMLTextAreaElement | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<SearchMatch[] | null>(null);
  const [composing, setComposing] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const inbox = data?.inbox ?? [];
  const conversations = data?.conversations ?? [];
  const archived = data?.archivedConversations ?? [];
  const sent = data?.sent ?? [];
  const contacts = data?.contacts ?? [];
  const blocked = unauthorized || !!pageError || loading;
  const totalUnread = conversations.reduce((n, c) => n + (c.unreadCount || 0), 0);

  const openThread = useCallback((conversationId: string) => {
    setThreadLoading(true);
    setActionError(null);
    fetch(
      `/api/customer/learn/sections?section=messages&thread=${encodeURIComponent(conversationId)}`,
    )
      .then(async (r) => {
        if (!r.ok) return null;
        return r.json();
      })
      .then((d) => {
        if (d?.thread) {
          setThread(d.thread as Thread);
          fetch('/api/customer/learn/sections', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              section: 'messages',
              action: 'mark_read',
              conversationId,
            }),
          }).catch(() => undefined);
        } else {
          setActionError('Could not open this conversation right now.');
        }
      })
      .catch(() => setActionError('Could not open this conversation right now.'))
      .finally(() => setThreadLoading(false));
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [thread]);

  const sendReply = useCallback(() => {
    if (!thread || sending) return;
    const text = replyText.trim();
    if (!text) return;
    setSending(true);
    setActionError(null);
    fetch('/api/customer/learn/sections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        section: 'messages',
        action: 'reply',
        conversationId: thread.id,
        body: text,
      }),
    })
      .then(async (r) => {
        if (!r.ok) return null;
        return r.json();
      })
      .then((d) => {
        if (d?.ok) {
          setReplyText('');
          setThread((prev) =>
            prev
              ? {
                  ...prev,
                  messages: [
                    ...prev.messages,
                    {
                      id: d.message?.id || `local-${Date.now()}`,
                      senderId: 'self',
                      senderName: 'You',
                      isSelf: true,
                      body: text,
                      createdAt: d.message?.createdAt || new Date().toISOString(),
                    },
                  ],
                }
              : prev,
          );
          reload();
        } else {
          setActionError('Your message could not be sent. Please try again.');
        }
      })
      .catch(() => setActionError('Your message could not be sent. Please try again.'))
      .finally(() => setSending(false));
  }, [thread, replyText, sending, reload]);

  const runSearch = useCallback(() => {
    const q = query.trim();
    if (q.length < 2) {
      setMatches(null);
      return;
    }
    fetch(
      `/api/customer/learn/sections?section=messages&q=${encodeURIComponent(q)}`,
    )
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => setMatches((d?.searchMatches as SearchMatch[]) ?? []))
      .catch(() => setMatches([]));
  }, [query]);

  const sendCompose = useCallback(() => {
    if (sending) return;
    if (!composeTo) {
      setActionError('Choose who this message goes to.');
      return;
    }
    if (!composeBody.trim()) {
      setActionError('Write a message first.');
      return;
    }
    setSending(true);
    setActionError(null);
    fetch('/api/customer/learn/sections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        section: 'messages',
        action: 'compose',
        recipientUserId: composeTo,
        subject: composeSubject.trim(),
        body: composeBody.trim(),
      }),
    })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && d.conversationId) {
          setComposing(false);
          setComposeTo('');
          setComposeSubject('');
          setComposeBody('');
          setFolder('inbox');
          reload();
          openThread(String(d.conversationId));
        } else {
          setActionError('Your message could not be sent. Please try again.');
        }
      })
      .catch(() => setActionError('Your message could not be sent. Please try again.'))
      .finally(() => setSending(false));
  }, [composeTo, composeSubject, composeBody, sending, reload, openThread]);

  const participantNames = (c: Conversation) =>
    c.participants
      .filter((p) => !p.isSelf)
      .map((p) => p.name || 'Participant')
      .join(', ');

  const conversationRow = (c: Conversation) => (
    <button
      key={c.id}
      onClick={() => openThread(c.id)}
      className="block w-full rounded-xl border bg-card px-5 py-4 text-left shadow-sm transition-colors hover:border-primary/50"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="flex min-w-0 items-center gap-2 text-[14px] font-semibold text-foreground">
          <span className="truncate">{c.subject || 'Conversation'}</span>
          {c.unreadCount > 0 && (
            <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
              {c.unreadCount} new
            </span>
          )}
        </h3>
        <span className="shrink-0 text-[11.5px] text-muted-foreground">
          {prettyDateTime(c.lastMessageAt) ?? ''}
        </span>
      </div>
      {participantNames(c) && (
        <p className="mt-0.5 flex items-center gap-1 text-[12px] text-muted-foreground">
          <Users className="size-3.5" /> {participantNames(c)}
          {c.courseTitle ? ` · ${c.courseTitle}` : ''}
        </p>
      )}
      {c.lastBody && (
        <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
          {c.lastBody}
        </p>
      )}
    </button>
  );

  return (
    <LearnSectionShell
      active="messages"
      title="Messages"
      intro="Messages from the school and your classroom conversations."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {actionError && (
        <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-[12.5px] font-medium text-destructive">
          {actionError}
        </p>
      )}

      {!blocked && thread && (
        <div className="space-y-4">
          <button
            onClick={() => {
              setThread(null);
              reload();
            }}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
          >
            <ArrowLeft className="size-3.5" /> Back to messages
          </button>
          <section aria-label="Conversation thread" className="rounded-xl border bg-card shadow-sm">
            <header className="border-b px-5 py-4">
              <h2 className="text-[15px] font-semibold text-foreground">
                {thread.subject || 'Conversation'}
              </h2>
              {thread.courseTitle && (
                <p className="mt-0.5 text-[12px] text-muted-foreground">{thread.courseTitle}</p>
              )}
            </header>
            <div className="max-h-[55vh] space-y-3 overflow-y-auto px-5 py-4">
              {thread.messages.length === 0 && (
                <p className="text-[13px] text-muted-foreground">
                  No messages in this conversation yet. Send the first one below.
                </p>
              )}
              {thread.messages.map((m) => (
                <div key={m.id} className={cn('flex', m.isSelf ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[80%] rounded-2xl px-4 py-2.5',
                      m.isSelf
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-foreground',
                    )}
                  >
                    {!m.isSelf && m.senderName && (
                      <p className="mb-0.5 text-[11px] font-semibold opacity-80">{m.senderName}</p>
                    )}
                    <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed">{m.body}</p>
                    <p
                      className={cn(
                        'mt-1 text-right text-[10.5px]',
                        m.isSelf ? 'text-primary-foreground/70' : 'text-muted-foreground',
                      )}
                    >
                      {prettyDateTime(m.createdAt) ?? ''}
                    </p>
                  </div>
                </div>
              ))}
              <div ref={threadEndRef} />
            </div>
            <div className="border-t px-5 py-4">
              <div className="flex items-end gap-2">
                <textarea
                  ref={replyBoxRef}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={2}
                  maxLength={4000}
                  placeholder="Write a reply…"
                  aria-label="Reply"
                  className="min-h-11 flex-1 rounded-lg border bg-background px-3 py-2.5 text-[13.5px] outline-none focus:border-primary"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) sendReply();
                  }}
                />
                <Button
                  onClick={sendReply}
                  disabled={sending || !replyText.trim()}
                  className="h-11 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.1em]"
                >
                  <Send className="mr-1.5 size-4" />
                  {sending ? 'Sending…' : 'Send'}
                </Button>
              </div>
            </div>
          </section>

          {/* Contact panel (§6.16.9.3.1–9.3.4) */}
          {(() => {
            const convo = [...conversations, ...archived].find((c) => c.id === thread.id);
            const others = (convo?.participants ?? []).filter((pt) => !pt.isSelf);
            if (others.length === 0) return null;
            return (
              <section aria-label="Contact panel" className="rounded-xl border bg-card p-5 shadow-sm">
                <div className="grid gap-5 md:grid-cols-3">
                  {others.map((pt) => (
                    <div key={pt.userId} className="space-y-3">
                      <div className="flex items-center gap-3">
                        <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-[14px] font-bold text-primary">
                          {(pt.name || 'P').slice(0, 1).toUpperCase()}
                        </span>
                        <span>
                          <span className="block text-[13.5px] font-semibold text-foreground">{pt.name || 'Participant'}</span>
                          <span className="block text-[11.5px] capitalize text-muted-foreground">{(pt.role || 'participant').replaceAll('_', ' ')}</span>
                        </span>
                      </div>
                      <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                        {(pt.role || 'Participant').replaceAll('_', ' ')} in this{' '}
                        {(thread.conversationType || 'direct').replaceAll('_', ' ')} conversation
                        {thread.courseTitle ? ` for ${thread.courseTitle}` : ''}. You reach them here —
                        replies land in their portal inbox.
                      </p>
                      {(data?.contactFiles?.[pt.userId] ?? []).length > 0 && (
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Shared files</p>
                          <ul className="mt-1.5 space-y-1">
                            {(data?.contactFiles?.[pt.userId] ?? []).slice(0, 4).map((f, i) => (
                              <li key={i} className="flex items-center justify-between gap-2 text-[12.5px]">
                                <span className="truncate font-medium text-foreground">{f.fileName}</span>
                                <span className="shrink-0 text-[11px] text-muted-foreground">{prettyDate(f.sharedAt) ?? ''}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  ))}
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Quick actions</p>
                    <div className="mt-2 grid gap-1.5">
                      <button
                        onClick={() => replyBoxRef.current?.focus()}
                        className="rounded-lg border px-3 py-2 text-left text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60"
                      >
                        Reply in this thread
                      </button>
                      <Link href="/customer/learn/files" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                        Open my files
                      </Link>
                      <Link href="/customer/learn/share" className="rounded-lg border px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-muted/60">
                        Share a file or page
                      </Link>
                    </div>
                  </div>
                </div>
              </section>
            );
          })()}
        </div>
      )}

      {!blocked && !thread && (
        <div className="space-y-5">
          {/* Folder tabs + compose + search (§6.16.9.1.2 / 9.1.3 / 9.1.5) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Message folders">
              {(
                [
                  { key: 'inbox', label: 'Inbox', icon: Inbox, count: totalUnread },
                  { key: 'sent', label: 'Sent', icon: SendHorizonal, count: 0 },
                  { key: 'archived', label: 'Archived', icon: Archive, count: 0 },
                ] as { key: Folder; label: string; icon: typeof Inbox; count: number }[]
              ).map((t) => (
                <button
                  key={t.key}
                  role="tab"
                  aria-selected={folder === t.key}
                  onClick={() => setFolder(t.key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors',
                    folder === t.key
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  <t.icon className="size-3.5" />
                  {t.label}
                  {t.count > 0 ? ` (${t.count})` : ''}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runSearch()}
                  placeholder="Search messages…"
                  aria-label="Search messages"
                  className="h-9 w-48 rounded-lg border bg-background px-3 text-[13px] outline-none focus:border-primary"
                />
                <Button variant="outline" onClick={runSearch} className="h-9 rounded-lg px-3">
                  <Search className="size-4" />
                </Button>
              </div>
              <Button
                onClick={() => setComposing((v) => !v)}
                className="h-9 rounded-lg px-3.5 text-[12px] font-bold uppercase tracking-[0.1em]"
              >
                <PenLine className="mr-1.5 size-4" /> New message
              </Button>
            </div>
          </div>

          {/* Compose (§6.16.9.1.3) */}
          {composing && (
            <section aria-label="New message" className="space-y-3 rounded-xl border bg-card p-5 shadow-sm">
              {contacts.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">
                  You don&apos;t have any contacts yet. When you join a course
                  or a cohort, your instructors and classmates will appear here.
                </p>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      To
                    </span>
                    <select
                      value={composeTo}
                      onChange={(e) => setComposeTo(e.target.value)}
                      className="h-10 w-full rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                    >
                      <option value="">Choose a contact…</option>
                      {contacts.map((c) => (
                        <option key={c.userId} value={c.userId}>
                          {c.name || 'Contact'}
                          {c.context ? ` — ${c.context}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      Subject
                    </span>
                    <input
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      maxLength={200}
                      className="h-10 w-full rounded-lg border bg-background px-3 text-[13.5px] outline-none focus:border-primary"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      Message
                    </span>
                    <textarea
                      value={composeBody}
                      onChange={(e) => setComposeBody(e.target.value)}
                      rows={4}
                      maxLength={4000}
                      className="w-full rounded-lg border bg-background px-3 py-2.5 text-[13.5px] outline-none focus:border-primary"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => setComposing(false)}>
                      Cancel
                    </Button>
                    <Button
                      onClick={sendCompose}
                      disabled={sending}
                      className="h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]"
                    >
                      <Send className="mr-1.5 size-4" />
                      {sending ? 'Sending…' : 'Send message'}
                    </Button>
                  </div>
                </>
              )}
            </section>
          )}

          {/* Search results (§6.16.9.1.5) */}
          {matches !== null && (
            <section aria-label="Search results" className="space-y-2.5">
              <h2 className="text-[15px] font-semibold text-foreground">
                Search results
                <button
                  onClick={() => setMatches(null)}
                  className="ml-3 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
                >
                  Clear
                </button>
              </h2>
              {matches.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">
                  No messages match that search.
                </p>
              ) : (
                matches.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => openThread(m.conversationId)}
                    className="block w-full rounded-xl border bg-card px-5 py-3.5 text-left shadow-sm transition-colors hover:border-primary/50"
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-3">
                      <span className="text-[13px] font-semibold text-foreground">
                        {m.conversationTitle || 'Conversation'}
                        {m.senderName ? ` · ${m.senderName}` : ''}
                      </span>
                      <span className="text-[11.5px] text-muted-foreground">
                        {prettyDateTime(m.createdAt) ?? ''}
                      </span>
                    </span>
                    <span className="mt-1 line-clamp-2 block text-[12.5px] text-muted-foreground">
                      {m.body}
                    </span>
                  </button>
                ))
              )}
            </section>
          )}

          {folder === 'inbox' && (
            <div className="space-y-6">
              {inbox.length === 0 && conversations.length === 0 && (
                <LearnEmptyState icon={MessageSquare} title="No messages yet">
                  Nothing here yet. School announcements and your classroom
                  conversations will collect on this page.
                </LearnEmptyState>
              )}
              {inbox.length > 0 && (
                <section aria-label="School messages" className="space-y-2.5">
                  <h2 className="text-[15px] font-semibold text-foreground">From the school</h2>
                  {inbox.map((m) => (
                    <article key={m.id} className="rounded-xl border bg-card p-5 shadow-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-3">
                        <h3 className={cn('text-[14.5px] text-foreground', m.isRead ? 'font-medium' : 'font-semibold')}>
                          {m.senderName || m.subject || 'School message'}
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
                  {/* Conversation categories (§6.16.9.1.3) */}
                  <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Conversation categories">
                    {['all', ...Array.from(new Set(conversations.map((c) => c.conversationType || 'direct')))].map((t) => (
                      <button
                        key={t}
                        role="tab"
                        aria-selected={category === t}
                        onClick={() => setCategory(t)}
                        className={cn(
                          'rounded-full px-3 py-1 text-[11.5px] font-semibold capitalize transition-colors',
                          category === t ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {t.replaceAll('_', ' ')}
                      </button>
                    ))}
                  </div>
                  {(category === 'all'
                    ? conversations
                    : conversations.filter((c) => (c.conversationType || 'direct') === category)
                  ).map(conversationRow)}
                  {category !== 'all' &&
                    conversations.filter((c) => (c.conversationType || 'direct') === category).length === 0 && (
                      <p className="text-[13px] text-muted-foreground">No conversations in this category.</p>
                    )}
                </section>
              )}
            </div>
          )}

          {folder === 'sent' && (
            <div className="space-y-2.5">
              {sent.length === 0 ? (
                <LearnEmptyState icon={SendHorizonal} title="Nothing sent yet">
                  Messages you send will appear here.
                </LearnEmptyState>
              ) : (
                sent.map((s) => (
                  <article key={s.id} className="rounded-xl border bg-card px-5 py-4 shadow-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <h3 className="text-[13.5px] font-semibold text-foreground">
                        {s.conversationTitle || 'Message'}
                      </h3>
                      <span className="shrink-0 text-[11.5px] text-muted-foreground">
                        {prettyDateTime(s.sentAt) ?? ''}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
                      {s.body}
                    </p>
                    {s.conversationId && (
                      <button
                        onClick={() => openThread(s.conversationId as string)}
                        className="mt-2 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
                      >
                        Open conversation
                      </button>
                    )}
                  </article>
                ))
              )}
            </div>
          )}

          {folder === 'archived' && (
            <div className="space-y-2.5">
              {archived.length === 0 ? (
                <LearnEmptyState icon={Archive} title="No archived conversations">
                  Archived conversations will appear here.
                </LearnEmptyState>
              ) : (
                archived.map(conversationRow)
              )}
            </div>
          )}

          {threadLoading && (
            <p className="text-[12.5px] text-muted-foreground">Opening conversation…</p>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
