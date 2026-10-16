'use client';

// ============================================================================
// Customer Portal — Pawzsly Memory (Sunny, 2026-10-14: "add a memory page.
// Where conversations are saved.").
//
// Every conversation a signed-in customer has with Pawzsly is saved to
// their account (pawzly_chat_sessions / pawzly_chat_messages, written by
// /api/pawzly/chat). This page is where those conversations live: the
// list, the way back into one (opening resumes it in the one Pawzsly
// store — same thread, same context), and delete. Their data, their
// control.
//
// Honest states only: guests get the sign-in card (the API 401s — no
// data ever renders), a customer with no saved conversations gets a
// plain empty state, and nothing here invents a conversation.
// ============================================================================

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { History, Loader2, LogIn, MessageCircle, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PAWZSLY_CONTEXT_META, isPawzslyContext } from '@/lib/pawzsly/context';
import {
  loadPawzslyConversation,
  resumePawzslyConversation,
} from '@/components/site/islands/pawzsly-chat';

interface SavedConversation {
  id: string;
  title: string | null;
  context: string | null;
  contexts: string[];
  message_count: number;
  created_at: string | null;
  updated_at: string | null;
}

type PageState = 'loading' | 'guest' | 'error' | 'ready';

function formatWhen(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · ${d.toLocaleTimeString(
    undefined,
    { hour: 'numeric', minute: '2-digit' },
  )}`;
}

function contextLabel(id: string): string {
  return isPawzslyContext(id) ? PAWZSLY_CONTEXT_META[id].label : id;
}

export default function PawzslyMemoryPage() {
  const [state, setState] = useState<PageState>('loading');
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const res = await fetch('/api/pawzly/conversations');
      if (res.status === 401) {
        setState('guest');
        return;
      }
      if (!res.ok) throw new Error('list_failed');
      const data = await res.json();
      setConversations(Array.isArray(data.conversations) ? data.conversations : []);
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openConversation = async (id: string) => {
    if (openingId) return;
    setOpeningId(id);
    setNotice(null);
    // Same loader the panel's on-open server sync uses — the page and
    // the panel resolve a saved conversation through one code path, so
    // both surfaces always show the same record the same way.
    const loaded = await loadPawzslyConversation(id);
    if (loaded.status === 'not_found' || loaded.status === 'unauthorized') {
      setConversations((prev) => prev.filter((c) => c.id !== id));
      setNotice('That conversation is no longer saved.');
      setOpeningId(null);
      return;
    }
    if (loaded.status !== 'ok') {
      setNotice("Couldn't open that conversation just now — try again in a moment.");
      setOpeningId(null);
      return;
    }
    const conv = loaded.conversation;
    resumePawzslyConversation({
      sessionId: conv.id,
      context: conv.context,
      triageSessionId: conv.triage_session_id,
      messages: conv.messages,
    });
    setOpeningId(null);
  };

  const deleteConversation = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setNotice(null);
    try {
      const res = await fetch(`/api/pawzly/conversations/${id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error('delete_failed');
      setConversations((prev) => prev.filter((c) => c.id !== id));
      setConfirmDeleteId(null);
    } catch {
      setNotice("Couldn't delete that conversation just now — try again in a moment.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
          <History className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h1 className="text-xl font-bold text-neutral-900">Pawzsly Memory</h1>
          <p className="mt-0.5 text-sm text-neutral-500">
            Your saved conversations with Pawzsly. Pick one up right where you left it.
          </p>
        </div>
      </div>

      {state === 'loading' && (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-neutral-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading your conversations…
        </div>
      )}

      {state === 'guest' && (
        <div className="mt-8 rounded-2xl border border-neutral-200 bg-white p-6 text-center">
          <LogIn className="mx-auto h-6 w-6 text-neutral-400" aria-hidden />
          <p className="mt-3 font-semibold text-neutral-900">Sign in to see your saved conversations</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-neutral-500">
            Pawzsly saves conversations to your account, so they&apos;re here when you come back. Guests can chat
            with Pawzsly anytime — those chats just aren&apos;t saved.
          </p>
          <Button asChild className="mt-4 rounded-full">
            <Link href="/access-customer">Sign in</Link>
          </Button>
        </div>
      )}

      {state === 'error' && (
        <div className="mt-8 rounded-2xl border border-neutral-200 bg-white p-6 text-center">
          <p className="font-semibold text-neutral-900">Couldn&apos;t load your conversations</p>
          <p className="mt-1 text-sm text-neutral-500">Something went wrong on our side — your saved chats are safe.</p>
          <Button variant="outline" className="mt-4 rounded-full" onClick={load}>
            Try again
          </Button>
        </div>
      )}

      {state === 'ready' && conversations.length === 0 && (
        <div className="mt-8 rounded-2xl border border-neutral-200 bg-white p-6 text-center">
          <Sparkles className="mx-auto h-6 w-6 text-neutral-400" aria-hidden />
          <p className="mt-3 font-semibold text-neutral-900">No saved conversations yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-neutral-500">
            When you chat with Pawzsly while signed in, the conversation is saved here automatically — product
            questions, booking help, tele-triage, all of it.
          </p>
        </div>
      )}

      {state === 'ready' && conversations.length > 0 && (
        <>
          {notice && (
            <p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
              {notice}
            </p>
          )}
          <ul className="mt-6 space-y-3">
            {conversations.map((c) => (
              <li key={c.id} className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-500">
                    <MessageCircle className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-neutral-900">{c.title || 'Untitled conversation'}</p>
                    <p className="mt-0.5 text-xs text-neutral-500">
                      {formatWhen(c.updated_at)}
                      {c.message_count > 0 && (
                        <>
                          {' · '}
                          {c.message_count} {c.message_count === 1 ? 'message' : 'messages'}
                        </>
                      )}
                    </p>
                    {c.contexts.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {c.contexts.map((ctx) => (
                          <span
                            key={ctx}
                            className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-700"
                          >
                            {contextLabel(ctx)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 pl-12">
                  {confirmDeleteId === c.id ? (
                    <>
                      <span className="text-sm text-neutral-600">Delete this conversation?</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="rounded-full"
                        disabled={deletingId === c.id}
                        onClick={() => deleteConversation(c.id)}
                      >
                        {deletingId === c.id ? 'Deleting…' : 'Yes, delete'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="rounded-full"
                        disabled={deletingId === c.id}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Keep it
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        className="rounded-full"
                        disabled={openingId === c.id}
                        onClick={() => openConversation(c.id)}
                      >
                        {openingId === c.id ? 'Opening…' : 'Open conversation'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="rounded-full text-neutral-500"
                        onClick={() => setConfirmDeleteId(c.id)}
                      >
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
