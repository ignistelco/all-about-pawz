'use client';

// ============================================================================
// Quick Check (§6.16.3.3.1 Multiple-Choice Questions / §6.16.3.3.2 Text
// Answer Input) — the quiz-taking surface the quizzes list always promised
// ("take it inside your classroom") but never had. Questions come from
// /api/customer/learn/quiz with correct answers stripped; submitting
// records the attempt in lms.quiz_attempts / lms.quiz_attempt_answers,
// grades objective questions server-side, and lands the grade in
// lms.grade_book — which is what the grades page reads. Text answers are
// recorded for a person to grade; the result says so plainly.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  HelpCircle,
  Hourglass,
  RotateCcw,
  Send,
  Trophy,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
} from '@/components/pawz/customer/learn-sections';

interface QuizOption {
  id: string;
  text: string;
}

interface QuizQuestion {
  questionId: string;
  questionType: string;
  questionText: string;
  options: QuizOption[];
  pointsPossible: number;
  isRequired: boolean;
  sortOrder: number;
}

interface QuizDetail {
  id: string;
  title: string;
  description: string | null;
  instructions: string | null;
  quizType: string | null;
  isPublished: boolean;
  passingScore: number | null;
  timeLimitMinutes: number | null;
  maxAttempts: number | null;
  showResultsToLearner: boolean;
  courseId: string;
  courseTitle: string;
  questions: QuizQuestion[];
  myAttempts: number;
  attemptsRemaining: number | null;
  available: boolean;
  unavailableReason: 'not_yet_open' | 'closed' | 'attempt_limit' | null;
}

interface AnswerResult {
  questionId: string;
  isCorrect: boolean | null;
  pointsEarned: number | null;
  pointsPossible: number;
  explanation: string | null;
  correctAnswerText: string | null;
  yourAnswerText: string | null;
}

interface SubmitResult {
  attemptId: string;
  attemptNumber: number;
  status: string;
  score: number;
  maxScore: number;
  percentage: number | null;
  isPassed: boolean | null;
  hasPendingReview: boolean;
  gradeLanded: boolean;
  results: AnswerResult[];
}

type AnswerState = Record<string, { selected: string[]; text: string }>;

const TEXT_INPUT_TYPES = new Set(['short_answer', 'fill_blank']);

export default function LearnQuizPage() {
  const params = useParams<{ id: string }>();
  const quizId = String(params?.id || '');
  const [quiz, setQuiz] = useState<QuizDetail | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [answers, setAnswers] = useState<AnswerState>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const startedAtRef = useRef<number>(Date.now());

  const load = useCallback(() => {
    if (!quizId) return;
    fetch(`/api/customer/learn/quiz?id=${encodeURIComponent(quizId)}`)
      .then(async (r) => {
        if (r.status === 401) {
          setUnauthorized(true);
          return null;
        }
        if (r.status === 404 || r.status === 403) {
          setNotFound(true);
          return null;
        }
        if (!r.ok) {
          setPageError('Could not load this quiz right now.');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d?.quiz) return;
        setQuiz(d.quiz as QuizDetail);
        setPageError(null);
        setAnswers({});
        setResult(null);
        startedAtRef.current = Date.now();
      })
      .catch(() => setPageError('Could not load this quiz right now.'));
  }, [quizId]);

  useEffect(() => {
    load();
  }, [load]);

  const setSelected = (questionId: string, optionId: string, multi: boolean) => {
    setAnswers((prev) => {
      const cur = prev[questionId] ?? { selected: [], text: '' };
      const selected = multi
        ? cur.selected.includes(optionId)
          ? cur.selected.filter((s) => s !== optionId)
          : [...cur.selected, optionId]
        : [optionId];
      return { ...prev, [questionId]: { ...cur, selected } };
    });
  };

  const setText = (questionId: string, text: string) => {
    setAnswers((prev) => {
      const cur = prev[questionId] ?? { selected: [], text: '' };
      return { ...prev, [questionId]: { ...cur, text } };
    });
  };

  const submit = useCallback(() => {
    if (!quiz || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    const payload = {
      quizId: quiz.id,
      timeSpentSeconds: Math.round((Date.now() - startedAtRef.current) / 1000),
      answers: quiz.questions.map((q) => {
        const a = answers[q.questionId] ?? { selected: [], text: '' };
        if (q.questionType === 'multiple_select') {
          return { questionId: q.questionId, selected: a.selected };
        }
        if (q.options.length > 0 && !TEXT_INPUT_TYPES.has(q.questionType)) {
          return { questionId: q.questionId, selected: a.selected[0] ?? '' };
        }
        return { questionId: q.questionId, text: a.text };
      }),
    };
    fetch('/api/customer/learn/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok) {
          if (r.status === 401) setUnauthorized(true);
          else if (d?.error === 'attempt_limit')
            setSubmitError('You have used all the attempts this quiz allows.');
          else if (d?.error === 'quiz_not_available')
            setSubmitError('This quiz is not open right now.');
          else if (d?.error === 'quiz_has_no_questions')
            setSubmitError('This quiz has no questions yet — there is nothing to submit.');
          else setSubmitError('Your attempt could not be recorded. Please try again.');
          return null;
        }
        return d;
      })
      .then((d) => {
        if (d?.result) setResult(d.result as SubmitResult);
      })
      .catch(() => setSubmitError('Your attempt could not be recorded. Please try again.'))
      .finally(() => setSubmitting(false));
  }, [quiz, answers, submitting]);

  const loading = quiz === null && !unauthorized && !pageError && !notFound;
  const blocked = unauthorized || !!pageError || loading;
  const resultByQuestion = new Map((result?.results ?? []).map((r) => [r.questionId, r]));
  const unansweredRequired =
    quiz?.questions.filter((q) => {
      if (!q.isRequired) return false;
      const a = answers[q.questionId];
      if (!a) return true;
      return a.selected.length === 0 && a.text.trim().length === 0;
    }).length ?? 0;

  return (
    <LearnSectionShell
      active="quizzes"
      title={quiz ? quiz.title : 'Quick Check'}
      intro={
        quiz
          ? `${quiz.courseTitle} · Quick check`
          : 'Answer the questions and submit — your attempt is recorded and graded.'
      }
    >
      <LearnSectionStates
        unauthorized={unauthorized}
        pageError={pageError}
        loading={loading}
        onRetry={load}
      />

      {!blocked && notFound && (
        <LearnEmptyState icon={HelpCircle} title="This quiz isn't available">
          It may not be part of a course you&apos;re enrolled in, or it may
          have been removed. Head back to your quizzes list to pick another.
        </LearnEmptyState>
      )}

      {!blocked && quiz && (
        <div className="space-y-5">
          <div>
            <Link
              href="/customer/learn/quizzes"
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary underline-offset-2 hover:underline"
            >
              <ArrowLeft className="size-3.5" /> All quizzes
            </Link>
          </div>

          <header className="rounded-xl border bg-card p-6 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              {!quiz.isPublished && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                  Draft — not yet published
                </span>
              )}
              {quiz.passingScore != null && (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                  Passing {quiz.passingScore}%
                </span>
              )}
              {quiz.timeLimitMinutes != null && (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground">
                  <Clock className="size-3.5" /> {quiz.timeLimitMinutes} min
                </span>
              )}
              <span className="text-[11.5px] font-medium text-muted-foreground">
                {quiz.myAttempts === 0
                  ? 'Not attempted yet'
                  : `${quiz.myAttempts} ${quiz.myAttempts === 1 ? 'attempt' : 'attempts'} recorded`}
                {quiz.attemptsRemaining != null
                  ? ` · ${quiz.attemptsRemaining} left`
                  : ''}
              </span>
            </div>
            {(quiz.description || quiz.instructions) && (
              <p className="mt-3 whitespace-pre-line text-[13.5px] leading-relaxed text-muted-foreground">
                {quiz.instructions || quiz.description}
              </p>
            )}
          </header>

          {!result && quiz.questions.length === 0 && (
            <LearnEmptyState icon={HelpCircle} title="No questions yet">
              The school hasn&apos;t added questions to this check yet. When
              they do, you&apos;ll be able to take it here.
            </LearnEmptyState>
          )}

          {!result && quiz.questions.length > 0 && !quiz.available && (
            <div className="rounded-xl border bg-card p-6 text-center shadow-sm">
              <Hourglass className="mx-auto size-7 text-warning" />
              <h2 className="mt-3 text-[16px] font-semibold text-foreground">
                {quiz.unavailableReason === 'attempt_limit'
                  ? 'No attempts left'
                  : quiz.unavailableReason === 'not_yet_open'
                    ? 'This quiz has not opened yet'
                    : 'This quiz is closed'}
              </h2>
              <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
                {quiz.unavailableReason === 'attempt_limit'
                  ? 'You have used all the attempts this quiz allows. Your recorded attempts and grades are on the quizzes and grades pages.'
                  : 'Check back when your instructor opens it.'}
              </p>
            </div>
          )}

          {!result && quiz.questions.length > 0 && quiz.available && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              {quiz.questions.map((q, i) => {
                const a = answers[q.questionId] ?? { selected: [], text: '' };
                const multi = q.questionType === 'multiple_select';
                return (
                  <fieldset key={q.questionId} className="rounded-xl border bg-card p-5 shadow-sm">
                    <legend className="sr-only">
                      Question {i + 1}: {q.questionText}
                    </legend>
                    <p className="text-[14.5px] font-semibold leading-snug text-foreground">
                      <span className="mr-2 text-muted-foreground">{i + 1}.</span>
                      {q.questionText}
                    </p>
                    <p className="mt-1 text-[11.5px] text-muted-foreground">
                      {q.pointsPossible} {q.pointsPossible === 1 ? 'point' : 'points'}
                      {multi ? ' · choose all that apply' : ''}
                      {q.isRequired ? ' · required' : ''}
                    </p>

                    {q.options.length > 0 && !TEXT_INPUT_TYPES.has(q.questionType) ? (
                      <div className="mt-3.5 space-y-2">
                        {q.options.map((opt) => {
                          const checked = a.selected.includes(opt.id);
                          return (
                            <label
                              key={opt.id}
                              className={cn(
                                'flex cursor-pointer items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13.5px] transition-colors',
                                checked
                                  ? 'border-primary bg-primary/5 font-medium text-foreground'
                                  : 'border-border text-foreground/85 hover:border-primary/40',
                              )}
                            >
                              <input
                                type={multi ? 'checkbox' : 'radio'}
                                name={`q-${q.questionId}`}
                                checked={checked}
                                onChange={() => setSelected(q.questionId, opt.id, multi)}
                                className="size-4 accent-primary"
                              />
                              {opt.text}
                            </label>
                          );
                        })}
                      </div>
                    ) : q.questionType === 'essay' ? (
                      <textarea
                        value={a.text}
                        onChange={(e) => setText(q.questionId, e.target.value)}
                        rows={5}
                        placeholder="Write your answer…"
                        className="mt-3.5 w-full rounded-lg border bg-background px-3.5 py-2.5 text-[13.5px] text-foreground outline-none focus:border-primary"
                      />
                    ) : (
                      <input
                        type="text"
                        value={a.text}
                        onChange={(e) => setText(q.questionId, e.target.value)}
                        placeholder="Type your answer…"
                        className="mt-3.5 w-full rounded-lg border bg-background px-3.5 py-2.5 text-[13.5px] text-foreground outline-none focus:border-primary"
                      />
                    )}
                  </fieldset>
                );
              })}

              {submitError && (
                <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-[13px] font-medium text-destructive">
                  {submitError}
                </p>
              )}
              {unansweredRequired > 0 && (
                <p className="text-[12.5px] text-muted-foreground">
                  {unansweredRequired} required{' '}
                  {unansweredRequired === 1 ? 'question is' : 'questions are'} still
                  unanswered — you can submit anyway, unanswered questions score zero.
                </p>
              )}
              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={submitting}
                  className="h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]"
                >
                  <Send className="mr-1.5 size-4" />
                  {submitting ? 'Recording…' : 'Submit answers'}
                </Button>
              </div>
            </form>
          )}

          {result && (
            <section className="space-y-4">
              <div className="rounded-xl border bg-card p-6 shadow-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex size-11 items-center justify-center rounded-full bg-primary/10">
                    <Trophy className="size-5.5 text-primary" />
                  </span>
                  <div>
                    <h2 className="text-[18px] font-semibold text-foreground">
                      {result.hasPendingReview
                        ? 'Attempt recorded — partly graded'
                        : 'Attempt graded'}
                    </h2>
                    <p className="text-[13px] text-muted-foreground">
                      Attempt {result.attemptNumber} · Score {result.score} /{' '}
                      {result.maxScore}
                      {result.percentage != null ? ` · ${result.percentage}%` : ''}
                    </p>
                  </div>
                  {result.isPassed != null && (
                    <span
                      className={cn(
                        'ml-auto rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide',
                        result.isPassed
                          ? 'bg-primary/10 text-primary'
                          : 'bg-destructive/10 text-destructive',
                      )}
                    >
                      {result.isPassed ? 'Passed' : 'Not passed yet'}
                    </span>
                  )}
                </div>
                {result.hasPendingReview && (
                  <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
                    Some answers are written answers — a person will grade those, and
                    your final grade will update on the grades page when they do.
                    The score above covers the auto-graded questions only.
                  </p>
                )}
                {result.gradeLanded && quiz.showResultsToLearner && (
                  <p className="mt-3 text-[13px] text-muted-foreground">
                    This grade is now on your{' '}
                    <Link href="/customer/learn/grades" className="font-semibold text-primary underline-offset-2 hover:underline">
                      grades page
                    </Link>
                    .
                  </p>
                )}
              </div>

              <ol className="space-y-3">
                {quiz.questions.map((q, i) => {
                  const r = resultByQuestion.get(q.questionId);
                  if (!r) return null;
                  return (
                    <li key={q.questionId} className="rounded-xl border bg-card p-5 shadow-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="min-w-0 text-[14px] font-semibold leading-snug text-foreground">
                          <span className="mr-2 text-muted-foreground">{i + 1}.</span>
                          {q.questionText}
                        </p>
                        {r.isCorrect === null ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                            <Hourglass className="size-3" /> Awaiting review
                          </span>
                        ) : r.isCorrect ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                            <CheckCircle2 className="size-3" /> Correct · {r.pointsEarned}/{r.pointsPossible}
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-destructive/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-destructive">
                            <XCircle className="size-3" /> Not quite · 0/{r.pointsPossible}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-[13px] text-muted-foreground">
                        Your answer: {r.yourAnswerText || '—'}
                      </p>
                      {r.correctAnswerText && r.isCorrect === false && (
                        <p className="mt-1 text-[13px] text-foreground/85">
                          Correct answer: {r.correctAnswerText}
                        </p>
                      )}
                      {r.explanation && (
                        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                          {r.explanation}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>

              <div className="flex flex-wrap gap-3">
                <Button
                  variant="outline"
                  onClick={load}
                  className="h-10 rounded-lg text-[12px] font-semibold"
                >
                  <RotateCcw className="mr-1.5 size-4" /> Take it again
                </Button>
                <Button asChild className="h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]">
                  <Link href="/customer/learn/grades">View grades</Link>
                </Button>
              </div>
            </section>
          )}
        </div>
      )}
    </LearnSectionShell>
  );
}
