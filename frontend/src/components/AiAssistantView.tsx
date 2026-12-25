'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  CitedAnswerChatInput,
  type CitedSentence,
  type CitedSource,
  type CitedStatus,
} from '@/components/ui/cited-answer-chat-input';
import { apiAssistant } from '@/lib/api';

const TONE_BADGE: Record<number, string> = {
  1: 'from-chart-1 to-chart-4',
  2: 'from-chart-2 to-chart-3',
  3: 'from-chart-3 to-chart-1',
  4: 'from-chart-4 to-chart-2',
  5: 'from-chart-5 to-chart-4',
};

const TONE_RING: Record<number, string> = {
  1: 'ring-chart-1',
  2: 'ring-chart-2',
  3: 'ring-chart-3',
  4: 'ring-chart-4',
  5: 'ring-chart-5',
};

interface TurnRecord {
  id: number;
  prompt: string;
  answerText: string;
}

export interface AiAssistantViewProps {
  merchantName?: string;
  userRole?: string;
  onOpenTab?: (tab: string) => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function AiAssistantView({
  merchantName = 'Store',
  userRole = 'owner',
  onOpenTab,
  showToast,
}: AiAssistantViewProps) {
  const [status, setStatus] = useState<CitedStatus>('idle');
  const [prompt, setPrompt] = useState('');
  const [draft, setDraft] = useState('');
  const [sources, setSources] = useState<CitedSource[]>([]);
  const [answer, setAnswer] = useState<CitedSentence[]>([]);
  const [answerNote, setAnswerNote] = useState<string | undefined>(undefined);
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [suggestedPrompts, setSuggestedPrompts] = useState<string[]>([
    'What is my confirmed net profit and margin breakdown this month?',
    'How much cash do I have on hand vs held at couriers right now?',
    'Which products are generating the most orders and do any lack cost prices?',
    'How are my courier delivery and return rates performing across carriers?',
  ]);
  const [history, setHistory] = useState<TurnRecord[]>([]);

  const timersRef = useRef<number[]>([]);
  const runIdRef = useRef(0);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    let active = true;
    apiAssistant
      .getPrompts()
      .then((res) => {
        if (active && Array.isArray(res?.prompts) && res.prompts.length > 0) {
          setSuggestedPrompts(res.prompts);
        }
      })
      .catch(() => {
        // Fallback suggestions already populated
      });
    return () => {
      active = false;
      clearTimers();
    };
  }, [clearTimers]);

  const handleStop = () => {
    runIdRef.current += 1;
    clearTimers();
    setStatus('idle');
    setDraft(prompt);
  };

  const handleReset = () => {
    runIdRef.current += 1;
    clearTimers();
    setStatus('idle');
    setPrompt('');
    setDraft('');
    setSources([]);
    setAnswer([]);
    setAnswerNote(undefined);
    setActiveSource(null);
    setHistory([]);
  };

  const runPrompt = async (question: string) => {
    const clean = question.trim();
    if (!clean) return;

    clearTimers();
    const myRun = ++runIdRef.current;

    if (status === 'done' && prompt && answer.length > 0) {
      setHistory((prev) => [
        ...prev.slice(-3),
        {
          id: Date.now(),
          prompt,
          answerText: answer.map((s) => s.text).join(' '),
        },
      ]);
    }

    setPrompt(clean);
    setAnswer([]);
    setAnswerNote(undefined);
    setActiveSource(null);
    setStatus('reading');
    setSources([
      { id: 'pnl', title: 'Scanning double-entry P&L ledger...', domain: 'reports.pnl', tone: 1, progress: 0.25 },
      { id: 'orders', title: 'Indexing orders & courier telemetry...', domain: 'orders.fulfillment', tone: 2, progress: 0.15 },
    ]);

    try {
      const historyPayload = history.flatMap((h) => [
        { role: 'user', content: h.prompt },
        { role: 'assistant', content: h.answerText },
      ]);

      const data = await apiAssistant.ask({
        question: clean,
        history: historyPayload,
      });

      if (runIdRef.current !== myRun) return;

      const resolvedSources: CitedSource[] = (data.sources || []).map((s) => ({
        ...s,
        progress: 0.35,
      }));
      setSources(resolvedSources);

      const t1 = window.setTimeout(() => {
        if (runIdRef.current !== myRun) return;
        setSources(resolvedSources.map((s) => ({ ...s, progress: 1 })));
      }, 240);
      timersRef.current.push(t1);

      const sentences = Array.isArray(data.answer) ? data.answer : [];
      const t2 = window.setTimeout(() => {
        if (runIdRef.current !== myRun) return;
        setStatus('answering');
        if (sentences.length === 0) {
          setAnswer([{ text: 'No matching store data was found for that question.' }]);
          setStatus('done');
          setAnswerNote(data.answer_note);
          return;
        }
        sentences.forEach((_sentence, index) => {
          const stepTimer = window.setTimeout(() => {
            if (runIdRef.current !== myRun) return;
            setAnswer(sentences.slice(0, index + 1));
            if (index === sentences.length - 1) {
              setStatus('done');
              setAnswerNote(data.answer_note);
            }
          }, index * 260);
          timersRef.current.push(stepTimer);
        });
      }, 480);
      timersRef.current.push(t2);
    } catch (err: unknown) {
      if (runIdRef.current !== myRun) return;
      const msg = err instanceof Error ? err.message : 'Unable to query AI assistant';
      showToast?.(msg, 'error');
      setStatus('done');
      setSources([]);
      setAnswer([{ text: msg }]);
    }
  };

  const handleSourceOpen = (source: CitedSource) => {
    setActiveSource(source.id);
    if (source.tab && onOpenTab) {
      onOpenTab(source.tab);
    }
  };

  return (
    <div className="w-full flex flex-col gap-5 pb-12">
      {/* Fernly Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--fy-text)] mb-1.5">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Every claim, footnoted · {merchantName}</span>
          </div>
          <h1 className="text-[28px] sm:text-[34px] font-semibold leading-[1.1] tracking-[-0.035em] text-foreground">
            AI Assistant
          </h1>
          <p className="mt-1.5 text-[14px] sm:text-[15px] text-[var(--fy-faint)]">
            Ask anything about your live double-entry books, courier cashflow, margins, or open alerts.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[var(--fy-soft)] px-3 py-1.5 text-[12px] font-semibold text-[var(--fy-text)]">
            <ShieldCheck className="w-3.5 h-3.5" />
            Role: {userRole.replace('_', ' ')}
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="fy-focus fy-ghost inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>New chat</span>
          </button>
        </div>
      </div>

      {/* Main Two-Column Fernly Bento Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Cited Answer Chat Workspace */}
        <section
          aria-label="Cited Answer Conversation"
          className="xl:col-span-7 rounded-[24px] bg-card border border-border/70 p-4 sm:p-6 shadow-[var(--fy-shadow)] flex flex-col justify-between min-h-[420px] sm:min-h-[540px]"
        >
          {history.length > 0 && (
            <div className="mb-4 flex flex-col gap-2 pb-3 border-b border-border/60">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Previous in session
              </span>
              {history.map((item) => (
                <div key={item.id} className="rounded-[14px] bg-muted/60 px-3.5 py-2.5 text-[12.5px]">
                  <p className="font-semibold text-foreground">{item.prompt}</p>
                  <p className="text-muted-foreground mt-0.5 line-clamp-2">{item.answerText}</p>
                </div>
              ))}
            </div>
          )}

          {status === 'idle' && (
            <div className="my-auto py-4 flex flex-col gap-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <Sparkles className="w-4 h-4 text-[var(--fy-mark)]" />
                <span>Suggested questions grounded in your store ledger</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {suggestedPrompts.map((qText) => (
                  <button
                    key={qText}
                    type="button"
                    onClick={() => runPrompt(qText)}
                    className="fy-focus text-left rounded-[16px] border border-border bg-muted/50 hover:bg-[var(--fy-soft)] hover:border-[var(--fy-600)]/50 p-3.5 text-[13px] font-medium text-foreground transition flex items-start justify-between gap-2 group"
                  >
                    <span className="leading-snug">{qText}</span>
                    <ArrowUpRight className="w-4 h-4 shrink-0 text-muted-foreground group-hover:text-[var(--fy-mark)] mt-0.5" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 flex flex-col">
            <CitedAnswerChatInput
              className="max-w-none flex-1"
              status={status}
              prompt={prompt}
              sources={sources}
              answer={answer}
              value={draft}
              onValueChange={setDraft}
              onSubmit={runPrompt}
              onStop={handleStop}
              onSourceClick={handleSourceOpen}
              activeSource={activeSource}
              onActiveSourceChange={setActiveSource}
              placeholder="Ask about sales, net profit, courier cashflow, SKU margins, or delays..."
              followUpPlaceholder="Ask a follow-up question..."
              answerNote={answerNote}
            />
          </div>
        </section>

        {/* Right: Synchronized Source Inspector & Quick Ledger Audits */}
        <div className="xl:col-span-5 flex flex-col gap-5">
          <section
            aria-label="Live Cited Data Sources"
            className="rounded-[24px] bg-card border border-border/70 p-5 shadow-[var(--fy-shadow)] flex flex-col gap-3.5 flex-1"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-foreground">
                  Verified Store Sources
                </h2>
                <p className="text-[12px] text-muted-foreground mt-0.5">
                  Hover citations to highlight records · click to jump to the underlying ledger
                </p>
              </div>
              <span className="rounded-full bg-[var(--fy-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--fy-text)]">
                {sources.length} linked
              </span>
            </div>

            {sources.length === 0 ? (
              <div className="my-auto rounded-[18px] border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground">
                Ask any question on the left to inspect cited Profit &amp; Loss, Orders, Cashflow, Inventory, and Alerts tables here.
              </div>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {sources.map((src, idx) => {
                  const tone = src.tone ?? (((idx % 5) + 1) as 1 | 2 | 3 | 4 | 5);
                  const isHighlighted = activeSource === src.id;
                  return (
                    <li key={src.id}>
                      <button
                        type="button"
                        onMouseEnter={() => setActiveSource(src.id)}
                        onMouseLeave={() => setActiveSource(null)}
                        onClick={() => handleSourceOpen(src)}
                        className={`fy-focus w-full text-left rounded-[16px] border p-3.5 transition-all flex items-start gap-3 ${
                          isHighlighted
                            ? `bg-[var(--fy-soft)] border-transparent ring-2 shadow-md ${TONE_RING[tone]}`
                            : 'bg-muted/45 border-border/70 hover:bg-muted/80'
                        }`}
                      >
                        <span
                          className={`flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-[11.5px] font-bold text-white ${TONE_BADGE[tone]}`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13.5px] font-semibold text-foreground truncate">
                              {src.title}
                            </span>
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                          </div>
                          {src.excerpt && (
                            <p className="mt-1 text-[12px] text-muted-foreground leading-snug">
                              {src.excerpt}
                            </p>
                          )}
                          <span className="mt-1.5 inline-block text-[10.5px] font-mono text-[var(--fy-faint)]">
                            {src.domain || 'clearbook.ledger'}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Fernly Swirl Quick Diagnostics Card */}
          <section className="fy-swirl rounded-[22px] p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-white/75">
                Instant Audits
              </span>
              <Sparkles className="w-4 h-4 text-[#9be2bc]" />
            </div>
            <p className="text-[15.5px] font-semibold text-white">
              Run one-click ledger &amp; courier diagnostics
            </p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Audit exceptions', q: 'Walk me through my open alerts in Needs Attention and what to fix first.' },
                { label: 'Check carrier rates', q: 'How are my courier delivery and return rates performing across carriers?' },
                { label: 'Cash & COD liquidity', q: 'How much cash do I have on hand vs held at couriers right now?' },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => runPrompt(item.q)}
                  className="fy-focus rounded-full bg-white/15 hover:bg-white/25 px-3.5 py-1.5 text-[12px] font-semibold text-white transition"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
