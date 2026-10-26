'use client';

// Learning Center — the live AI tutor panel.
//
// The conversational half of the AI teaching cluster: the records panel
// (AiTutorPortalPanel) shows the learner their AI consent, results, and
// recommendations; this panel is where the tutoring actually happens.
// It talks to /api/customer/learn/tutor: consent first (the learner opts
// in, and can revoke from here at any time), then a per-course chat
// grounded in the real course material. Honest states throughout —
// signed-out, consent-needed, no courses, tutor unavailable — are
// rendered as themselves, never as sample content.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';

interface CourseOption {
  id: string;
  title: string;
  enrolled: boolean;
}

interface ChatMessage {
  role: string;
  content: string;
}

type Phase = 'loading' | 'signed-out' | 'consent' | 'chat';

export function AiTutorChatPanel({ prompts }: { prompts?: string[] } = {}) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [courseId, setCourseId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // §6.16.11.1.2 — model selector (the gateway's configured set; the
  // choice persists server-side and the tutor honors it first-try).
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('');
  // §6.16.11.4 — attach one of my uploaded files to the next message.
  const [myFiles, setMyFiles] = useState<{ id: string; fileName: string }[] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [attached, setAttached] = useState<{ id: string; fileName: string } | null>(null);

  useEffect(() => {
    if (phase !== 'chat') return;
    let cancelled = false;
    fetch('/api/customer/learn/ai-preferences')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        if (Array.isArray(d.models)) setModels(d.models);
        setSelectedModel(typeof d.selected === 'string' ? d.selected : '');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [phase]);

  async function chooseModel(model: string) {
    setSelectedModel(model);
    await fetch('/api/customer/learn/ai-preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || null }),
    }).catch(() => {});
  }

  async function togglePicker() {
    const next = !pickerOpen;
    setPickerOpen(next);
    if (next && myFiles === null) {
      try {
        const res = await fetch('/api/customer/learn/sections?section=files');
        const d = res.ok ? await res.json() : null;
        setMyFiles(
          Array.isArray(d?.files)
            ? d.files.map((f: { id: string; fileName: string }) => ({ id: f.id, fileName: f.fileName }))
            : [],
        );
      } catch {
        setMyFiles([]);
      }
    }
  }

  const loadHistory = useCallback(async (cid: string) => {
    if (!cid) return;
    try {
      const res = await fetch(`/api/customer/learn/tutor?courseId=${encodeURIComponent(cid)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.messages)) {
        setMessages(
          data.messages.map((m: { role: string; content: string }) => ({
            role: m.role,
            content: m.content,
          })),
        );
      }
    } catch {
      /* history is a convenience; the chat still works without it */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/customer/learn/tutor');
        if (cancelled) return;
        if (res.status === 401) {
          setPhase('signed-out');
          return;
        }
        if (!res.ok) {
          setPhase('consent');
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        const opts: CourseOption[] = Array.isArray(data.courses) ? data.courses : [];
        setCourses(opts);
        if (data.consent !== 'granted') {
          setPhase('consent');
          return;
        }
        setPhase('chat');
        const first = opts.find((c) => c.enrolled) ?? opts[0];
        if (first) {
          setCourseId(first.id);
          loadHistory(first.id);
        }
      } catch {
        if (!cancelled) setPhase('consent');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadHistory]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, sending]);

  const course = courses.find((c) => c.id === courseId);

  async function grantConsent() {
    setError(null);
    try {
      const res = await fetch('/api/customer/learn/tutor', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'consent' }),
      });
      if (!res.ok) throw new Error('consent failed');
      setPhase('chat');
      const first = courses.find((c) => c.enrolled) ?? courses[0];
      if (first) {
        setCourseId(first.id);
        loadHistory(first.id);
      }
    } catch {
      setError("That didn't go through — please try again.");
    }
  }

  async function revokeConsent() {
    setError(null);
    try {
      await fetch('/api/customer/learn/tutor', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'revoke' }),
      });
    } catch {
      /* the phase change below is still the honest local state */
    }
    setMessages([]);
    setPhase('consent');
  }

  async function send(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || !courseId || sending) return;
    const file = attached;
    setInput('');
    setAttached(null);
    setPickerOpen(false);
    setError(null);
    setSending(true);
    setMessages((prev) => [
      ...prev,
      { role: 'user', content: file ? `${text}\n[Attached file: ${file.fileName}]` : text },
    ]);
    try {
      const res = await fetch('/api/customer/learn/tutor', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'message',
          courseId,
          message: text,
          ...(file ? { fileId: file.id } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        setPhase('consent');
        setError('AI tutoring needs your consent first — turn it on and your conversation continues.');
        return;
      }
      if (!res.ok || !data?.reply) {
        setError("The tutor couldn't answer just now — your message is saved, please try again in a moment.");
        return;
      }
      setMessages((prev) => [...prev, { role: 'assistant', content: String(data.reply) }]);
    } catch {
      setError("The tutor couldn't be reached — your message is saved, please try again in a moment.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-label="AI tutor chat" className="space-y-5">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">AI Tutor</h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
          Ask questions about your course material and get answers grounded in the course itself — the
          lessons and documents your program is built from, not general guesses.
        </p>
      </div>

      {phase === 'loading' && (
        <p className="text-[13px] text-muted-foreground">Loading the tutor…</p>
      )}

      {phase === 'signed-out' && (
        <p className="text-[13px] text-muted-foreground">
          Sign in to use the AI tutor — it works on your own courses and keeps your conversations on
          your record.
        </p>
      )}

      {phase === 'consent' && (
        <div className="space-y-3 rounded-lg border border-border bg-card p-4">
          <p className="text-[13px] leading-relaxed text-foreground">
            The AI tutor is off until you turn it on. With your consent, it answers from your course
            material, and your questions and its answers are kept on your learning record so you — and
            your instructors — can see the help you got. You can turn it off at any time; turning it
            off ends any open tutoring session.
          </p>
          {error && <p className="text-[12.5px] text-destructive">{error}</p>}
          <button
            type="button"
            onClick={grantConsent}
            className="rounded-lg bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground hover:opacity-90"
          >
            Turn on the AI tutor
          </button>
        </div>
      )}

      {phase === 'chat' && courses.length === 0 && (
        <p className="text-[13px] text-muted-foreground">
          No courses are available for tutoring yet — once a program is published or you&apos;re
          enrolled, the tutor can work through it with you here.
        </p>
      )}

      {phase === 'chat' && courses.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            <label className="flex min-w-0 flex-1 items-center gap-2 text-[12.5px] text-muted-foreground">
              <span className="shrink-0 font-medium">Course</span>
              <select
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  setMessages([]);
                  loadHistory(e.target.value);
                }}
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                    {c.enrolled ? ' — enrolled' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 items-center gap-2 text-[12.5px] text-muted-foreground">
              <span className="shrink-0 font-medium">Model</span>
              <select
                value={selectedModel}
                onChange={(e) => void chooseModel(e.target.value)}
                aria-label="Tutor model"
                className="min-w-0 rounded-lg border border-border bg-background px-2 py-1.5 text-[13px] text-foreground"
              >
                <option value="">Automatic (recommended)</option>
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={revokeConsent}
              className="shrink-0 text-[12px] font-medium text-muted-foreground underline-offset-2 hover:underline"
            >
              Turn off &amp; revoke consent
            </button>
          </div>

          <div ref={scrollRef} className="max-h-96 space-y-3 overflow-y-auto px-4 py-4">
            {messages.length === 0 && (
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                {course
                  ? `Ask me anything about “${course.title}” — a technique, a term, what a module covers. I answer from the course material itself.`
                  : 'Ask me anything about the course — I answer from its material.'}
              </p>
            )}
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={
                    m.role === 'user'
                      ? 'max-w-[85%] whitespace-pre-wrap rounded-lg bg-primary px-3.5 py-2.5 text-[13px] leading-relaxed text-primary-foreground'
                      : 'max-w-[85%] whitespace-pre-wrap rounded-lg bg-muted/60 px-3.5 py-2.5 text-[13px] leading-relaxed text-foreground'
                  }
                >
                  {m.content}
                </div>
              </div>
            ))}
            {sending && (
              <p className="text-[12.5px] text-muted-foreground">The tutor is reading the course material…</p>
            )}
          </div>

          {error && (
            <p className="border-t border-border px-4 py-2 text-[12.5px] text-destructive">{error}</p>
          )}

          {prompts && prompts.length > 0 && messages.length === 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-border px-4 pt-3" aria-label="Suggested prompts">
              {prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => send(p)}
                  disabled={sending || !courseId}
                  className="rounded-full border px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:border-primary/60 disabled:opacity-50"
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          {pickerOpen && (
            <div className="border-t border-border px-4 py-3" aria-label="Attach a file">
              {myFiles === null ? (
                <p className="text-[12.5px] text-muted-foreground">Loading your files…</p>
              ) : myFiles.length === 0 ? (
                <p className="text-[12.5px] text-muted-foreground">
                  You have no uploaded files yet — upload one from the Files page and it will be
                  available here.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {myFiles.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setAttached(f);
                        setPickerOpen(false);
                      }}
                      className="rounded-full border px-3 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:border-primary/60"
                    >
                      {f.fileName}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {attached && (
            <div className="flex items-center gap-2 border-t border-border px-4 pt-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[12px] font-medium text-primary">
                <Paperclip className="size-3" /> {attached.fileName}
                <button
                  type="button"
                  aria-label="Remove attachment"
                  onClick={() => setAttached(null)}
                  className="hover:opacity-70"
                >
                  <X className="size-3.5" />
                </button>
              </span>
              <span className="text-[11.5px] text-muted-foreground">
                The tutor will use this file for your next question.
              </span>
            </div>
          )}

          <div className="flex items-end gap-2 border-t border-border px-4 py-3">
            <button
              type="button"
              onClick={() => void togglePicker()}
              aria-expanded={pickerOpen}
              aria-label="Attach one of my files"
              className="shrink-0 rounded-lg border border-border px-2.5 py-2 text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <Paperclip className="size-4" />
            </button>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={2}
              maxLength={2000}
              placeholder={course ? `Ask about ${course.title}…` : 'Ask about the course…'}
              className="min-w-0 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-[13px] text-foreground"
            />
            <button
              type="button"
              onClick={() => send()}
              disabled={sending || !input.trim()}
              className="shrink-0 rounded-lg bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              Ask
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
