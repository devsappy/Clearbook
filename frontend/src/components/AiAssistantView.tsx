'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, RotateCcw } from 'lucide-react';
import {
  CitedAnswerChatInput,
  type CitedSentence,
  type CitedSource,
  type CitedStatus,
  type CitedTurnItem,
} from '@/components/ui/cited-answer-chat-input';
import { apiAssistant } from '@/lib/api';

interface AttachedDoc {
  name: string;
  preview: string;
}

interface PromptCardConfig {
  id: string;
  badge: string;
  badgeClass: string;
  cardClass: string;
  summary: string;
  question: string;
}

export interface AiAssistantViewProps {
  merchantName?: string;
  userName?: string;
  userRole?: string;
  onOpenTab?: (tab: string) => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const DEFAULT_PROMPT_CARDS: PromptCardConfig[] = [
  {
    id: 'profit',
    badge: 'Profit & Margins',
    badgeClass: 'bg-[#cbe3ff] text-[#0f172a]',
    cardClass:
      'from-slate-50 to-sky-50/75 dark:from-[#12171b] dark:via-[#131a20] dark:to-[#16222c] border-border/75 dark:border-white/[0.08]',
    summary: 'Break down net profit, COGS & margins',
    question: 'What is my confirmed net profit and margin breakdown this month?',
  },
  {
    id: 'cashflow',
    badge: 'Courier & Cash',
    badgeClass: 'bg-[#f7cbc6] text-[#1d0f0f]',
    cardClass:
      'from-stone-50 to-rose-50/75 dark:from-[#171212] dark:via-[#1a1314] dark:to-[#261414] border-border/75 dark:border-white/[0.08]',
    summary: 'Compare liquid cash vs COD at couriers',
    question: 'How much cash do I have on hand vs held at couriers right now?',
  },
  {
    id: 'alerts',
    badge: 'SKU & Alerts',
    badgeClass: 'bg-[#c8f4bb] text-[#0d1d0f]',
    cardClass:
      'from-stone-50 to-emerald-50/75 dark:from-[#111712] dark:via-[#121a14] dark:to-[#142316] border-border/75 dark:border-white/[0.08]',
    summary: 'Audit top SKUs, costs & open alerts',
    question: 'Which products are generating the most orders and do any lack cost prices?',
  },
];

export function AiAssistantView({
  merchantName = 'Store',
  userName,
  userRole = 'owner',
  onOpenTab,
  showToast,
}: AiAssistantViewProps) {
  const [status, setStatus] = useState<CitedStatus>('idle');
  const [prompt, setPrompt] = useState('');
  const [activeFileLabel, setActiveFileLabel] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sources, setSources] = useState<CitedSource[]>([]);
  const [answer, setAnswer] = useState<CitedSentence[]>([]);
  const [answerNote, setAnswerNote] = useState<string | undefined>(undefined);
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [attachedDoc, setAttachedDoc] = useState<AttachedDoc | null>(null);
  const [promptCards, setPromptCards] = useState<PromptCardConfig[]>(DEFAULT_PROMPT_CARDS);
  const [history, setHistory] = useState<CitedTurnItem[]>([]);

  const timersRef = useRef<number[]>([]);
  const runIdRef = useRef(0);

  const firstName = (userName || merchantName || 'there').trim().split(/\s+/)[0] || 'there';

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    let active = true;
    apiAssistant
      .getPrompts()
      .then((res) => {
        if (!active || !Array.isArray(res?.prompts) || res.prompts.length === 0) return;
        setPromptCards((prev) =>
          prev.map((card, index) =>
            res.prompts[index] ? { ...card, question: res.prompts[index] } : card
          )
        );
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
    setActiveFileLabel(null);
    setDraft('');
    setSources([]);
    setAnswer([]);
    setAnswerNote(undefined);
    setActiveSource(null);
    setAttachedDoc(null);
    setHistory([]);
  };

  const handleAttachFile = async (file: File) => {
    if (file.size > 512 * 1024) {
      showToast?.('Please attach a CSV, JSON, or text file under 512 KB.', 'info');
      return;
    }
    try {
      const text = await file.text();
      setAttachedDoc({
        name: file.name,
        preview: text.slice(0, 3500).trim(),
      });
      showToast?.(`Attached ${file.name}`, 'success');
    } catch {
      showToast?.('Could not read the selected file.', 'error');
    }
  };

  const runPrompt = async (question: string) => {
    const clean = question.trim();
    if (!clean) return;

    clearTimers();
    const myRun = ++runIdRef.current;

    if (status === 'done' && prompt && answer.length > 0) {
      setHistory((prev) => [
        ...prev.slice(-4),
        {
          id: Date.now(),
          prompt,
          answerText: answer.map((s) => s.text).join(' '),
          attachedFileName: activeFileLabel ?? undefined,
          sources,
        },
      ]);
    }

    const docSnapshot = attachedDoc;
    setAttachedDoc(null);
    setPrompt(clean);
    setActiveFileLabel(docSnapshot?.name ?? null);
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

      const queryWithDoc = docSnapshot
        ? `${clean}\n\n[Attached file "${docSnapshot.name}" excerpt]:\n${docSnapshot.preview}`
        : clean;

      const data = await apiAssistant.ask({
        question: queryWithDoc,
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
          }, index * 240);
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

  const inConversation = status !== 'idle' || history.length > 0;

  return (
    <section
      aria-label="AI Assistant Workspace"
      className="relative w-full flex-1 min-h-[560px] sm:min-h-[620px] lg:min-h-full rounded-[22px] border border-border/70 dark:border-white/[0.08] bg-card dark:bg-[#0b0e0e] flex flex-col"
    >
      {/* Decorative architectural backdrop isolated inside rounded clip */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[22px]">
        {/* Subtle architectural top square grid fading downward */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[320px] dark:hidden"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(15,23,20,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,20,0.045) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
            maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.35) 55%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.35) 55%, transparent 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[320px] hidden dark:block"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.045) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
            maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.4) 55%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.4) 55%, transparent 100%)',
          }}
        />
      </div>

      {/* Compact top control strip once a conversation starts */}
      {inConversation && (
        <div className="relative z-10 flex items-center justify-between gap-3 border-b border-border/60 dark:border-white/[0.07] px-5 py-3">
          <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <BookOpen className="size-3.5 text-[#0fd4c8]" aria-hidden="true" />
            <span className="font-medium text-foreground">{merchantName}</span>
            <span>· Role: {userRole.replace('_', ' ')}</span>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border/70 dark:border-white/10 bg-muted/70 dark:bg-white/[0.06] hover:bg-muted dark:hover:bg-white/[0.12] px-3 text-[12px] font-medium text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>New chat</span>
          </button>
        </div>
      )}

      {/* Centered Single-Column Stage */}
      <div
        className={`relative z-10 mx-auto flex w-full max-w-[760px] flex-1 min-h-0 flex-col px-4 sm:px-6 ${
          inConversation ? 'py-4 sm:py-5' : 'justify-center py-8 sm:py-12'
        }`}
      >
        {!inConversation && (
          <div className="mb-6 flex flex-col gap-6">
            {/* Greeting */}
            <div className="space-y-0.5">
              <h1 className="text-[28px] sm:text-[34px] font-normal leading-[1.18] tracking-[-0.03em] text-foreground">
                Hey! {firstName}
              </h1>
              <p className="text-[28px] sm:text-[34px] font-normal leading-[1.18] tracking-[-0.03em] text-foreground/95">
                What can I help with?
              </p>
            </div>

            {/* 3 Tinted Prompt Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {promptCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => runPrompt(card.question)}
                  className={`group flex flex-col items-start justify-between gap-3 rounded-[14px] border bg-gradient-to-br p-4 text-left transition-all hover:-translate-y-0.5 hover:border-foreground/20 dark:hover:border-white/20 outline-none focus-visible:ring-2 focus-visible:ring-ring ${card.cardClass}`}
                >
                  <span
                    className={`inline-flex items-center rounded-[7px] px-2.5 py-1 text-[12px] font-semibold tracking-[-0.01em] ${card.badgeClass}`}
                  >
                    {card.badge}
                  </span>
                  <span className="text-[12px] leading-snug text-muted-foreground group-hover:text-foreground/90 transition-colors line-clamp-2">
                    {card.summary}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Transcript + Bottom Composer */}
        <div className={inConversation ? 'flex flex-1 min-h-0 flex-col' : 'w-full shrink-0'}>
          <CitedAnswerChatInput
            className="w-full"
            status={status}
            prompt={prompt}
            attachedPromptLabel={activeFileLabel}
            sources={sources}
            answer={answer}
            history={history}
            value={draft}
            onValueChange={setDraft}
            onSubmit={runPrompt}
            onStop={handleStop}
            onSourceClick={handleSourceOpen}
            activeSource={activeSource}
            onActiveSourceChange={setActiveSource}
            placeholder="Ask me anything..."
            followUpPlaceholder="Ask a follow-up..."
            answerNote={answerNote}
            attachedFileName={attachedDoc?.name ?? null}
            onAttachFile={handleAttachFile}
            onRemoveAttachment={() => setAttachedDoc(null)}
          />
        </div>
      </div>
    </section>
  );
}
