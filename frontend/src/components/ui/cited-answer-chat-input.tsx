"use client";

import * as React from "react";
import {
  ArrowUp,
  BookOpen,
  BotMessageSquare,
  ChevronRight,
  ExternalLink,
  FileText,
  Paperclip,
  Square,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type CitedStatus = "idle" | "reading" | "answering" | "done";

export type CitedSource = {
  id: string;
  title: string;
  domain?: string;
  url?: string;
  /** Opens a specific app tab or action when clicked. */
  tab?: string;
  /** Short metric/excerpt preview for inspector panels. */
  excerpt?: string;
  /** 0 to 1 while the assistant reads it; omitted means finished. */
  progress?: number;
  /** Picks one of the five chart-token tints. Defaults to the source index. */
  tone?: 1 | 2 | 3 | 4 | 5;
};

export type CitedSentence = { text: string; cite?: string[] };

export type CitedTurnItem = {
  id: number | string;
  prompt: string;
  answerText: string;
  attachedFileName?: string;
  sources?: CitedSource[];
};

type DivProps = React.ComponentProps<"div">;

export type CitedAnswerChatInputProps = {
  status?: CitedStatus;
  prompt?: string;
  sources?: CitedSource[];
  /** Plain text, or sentences with the ids of the sources they cite. */
  answer?: string | CitedSentence[];
  /** Optional prior conversation turns rendered above the active response. */
  history?: CitedTurnItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
  onStop?: () => void;
  onSourceClick?: (source: CitedSource) => void;
  /** Host-driven highlight, for example from a sidebar. */
  activeSource?: string | null;
  onActiveSourceChange?: (id: string | null) => void;
  placeholder?: string;
  followUpPlaceholder?: string;
  answerNote?: string;
  disabled?: boolean;
  /** Optional client-side file attachment handler inside composer footer. */
  attachedFileName?: string | null;
  onAttachFile?: (file: File) => void;
  onRemoveAttachment?: () => void;
  attachedPromptLabel?: string | null;
  className?: string;
  ref?: DivProps["ref"];
};

const EMPTY_SOURCES: CitedSource[] = [];
const EMPTY_HISTORY: CitedTurnItem[] = [];
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const TONE_TILE = {
  1: "from-chart-1 to-chart-4",
  2: "from-chart-2 to-chart-3",
  3: "from-chart-3 to-chart-1",
  4: "from-chart-4 to-chart-2",
  5: "from-chart-5 to-chart-4",
} as const;
const TONE_CHIP = {
  1: "bg-chart-1/15 ring-chart-1/50",
  2: "bg-chart-2/15 ring-chart-2/50",
  3: "bg-chart-3/15 ring-chart-3/50",
  4: "bg-chart-4/20 ring-chart-4/60",
  5: "bg-chart-5/15 ring-chart-5/50",
} as const;
const TONE_BAR = {
  1: "bg-chart-1",
  2: "bg-chart-2",
  3: "bg-chart-3",
  4: "bg-chart-4",
  5: "bg-chart-5",
} as const;
const TONE_RING = {
  1: "ring-chart-1",
  2: "ring-chart-2",
  3: "ring-chart-3",
  4: "ring-chart-4",
  5: "ring-chart-5",
} as const;

function toneOf(source: CitedSource, index: number): 1 | 2 | 3 | 4 | 5 {
  return source.tone ?? (((index % 5) + 1) as 1 | 2 | 3 | 4 | 5);
}

function sentencesOf(answer: string | CitedSentence[]): CitedSentence[] {
  if (Array.isArray(answer)) return answer;
  return answer ? [{ text: answer }] : [];
}

export function CitedAnswerChatInput({
  status = "idle",
  prompt = "",
  sources = EMPTY_SOURCES,
  answer = "",
  history = EMPTY_HISTORY,
  value,
  defaultValue = "",
  onValueChange,
  onSubmit,
  onStop,
  onSourceClick,
  activeSource,
  onActiveSourceChange,
  placeholder = "Ask me anything...",
  followUpPlaceholder = "Ask a follow-up...",
  answerNote,
  disabled = false,
  attachedFileName,
  onAttachFile,
  onRemoveAttachment,
  attachedPromptLabel,
  className = "",
  ref,
}: CitedAnswerChatInputProps) {
  const [draft, setDraft] = React.useState(defaultValue);
  const [localActive, setLocalActive] = React.useState(null as string | null);
  const [expanded, setExpanded] = React.useState(status === "reading");
  const [reduced, setReduced] = React.useState(true);
  const transcript = React.useRef(null as HTMLDivElement | null);
  const header = React.useRef(null as HTMLSpanElement | null);
  const shimmer = React.useRef(null as Animation | null);
  const fileInputRef = React.useRef(null as HTMLInputElement | null);
  const seen = React.useRef(0);
  const regionId = React.useId();
  const inputValue = value ?? draft;
  const busy = status === "reading" || status === "answering";
  const active = activeSource === undefined ? localActive : activeSource;
  const sentences = sentencesOf(answer);
  const indexOf = (id: string) => sources.findIndex((source) => source.id === id);
  const completed =
    status === "done"
      ? sentences.map((s) => s.text).join(" ")
      : sentences
          .slice(0, -1)
          .map((s) => s.text)
          .join(" ");

  React.useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  React.useEffect(() => {
    if (status === "reading") setExpanded(true);
    if (status === "answering") setExpanded(false);
  }, [status]);

  // Text shimmer on the "Reading sources" header while the assistant works.
  React.useEffect(() => {
    shimmer.current?.cancel();
    shimmer.current = null;
    const el = header.current;
    if (!el || reduced || status !== "reading") return;
    shimmer.current = el.animate([{ backgroundPosition: "100% 0" }, { backgroundPosition: "0% 0" }], {
      duration: 1800,
      iterations: Infinity,
      easing: "linear",
    });
    return () => {
      shimmer.current?.cancel();
      shimmer.current = null;
    };
  }, [status, reduced]);

  // New source rows slide in; the transcript keeps the newest content in view.
  React.useLayoutEffect(() => {
    const box = transcript.current;
    if (!box) return;
    const rows = [...box.querySelectorAll("[data-source]")] as HTMLElement[];
    if (!reduced) {
      rows
        .slice(seen.current)
        .forEach((row, index) =>
          row.animate(
            [
              { opacity: 0, transform: "translateY(8px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            { duration: 360, delay: index * 60, easing: EASE, fill: "backwards" }
          )
        );
    }
    seen.current = status === "idle" ? 0 : rows.length;
    box.scrollTop = box.scrollHeight;
  }, [status, sources.length, sentences.length, history.length, expanded, reduced]);

  const setActive = (id: string | null) => {
    if (activeSource === undefined) setLocalActive(id);
    onActiveSourceChange?.(id);
  };

  const changeValue = (next: string) => {
    if (value === undefined) setDraft(next);
    onValueChange?.(next);
  };

  const submit = () => {
    const message = inputValue.trim();
    if (!message || busy || disabled || !onSubmit) return;
    onSubmit(message);
    changeValue("");
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file && onAttachFile) {
      onAttachFile(file);
    }
    event.target.value = "";
  };

  const chip = (id: string, key: string) => {
    const index = indexOf(id);
    const source = sources[index];
    if (!source) return null;
    const tone = toneOf(source, index);
    const highlighted = active === id;
    return (
      <button
        key={key}
        type="button"
        data-cite={id}
        aria-label={`Source ${index + 1}: ${source.title}`}
        aria-describedby={`${regionId}-${id}`}
        onMouseEnter={() => setActive(id)}
        onMouseLeave={() => setActive(null)}
        onFocus={() => setActive(id)}
        onBlur={() => setActive(null)}
        onClick={() => onSourceClick?.(source)}
        className={`mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-md px-1 align-text-top font-mono text-[10px] font-semibold leading-none text-foreground outline-none ring-1 transition-transform motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring ${TONE_CHIP[tone]} ${highlighted ? "-translate-y-0.5 ring-2" : ""}`}
      >
        {index + 1}
      </button>
    );
  };

  const hasConversation = status !== "idle" || history.length > 0;
  const canSend = !disabled && !busy && Boolean(inputValue.trim()) && Boolean(onSubmit);

  return (
    <div
      ref={ref}
      data-slot="cited-answer-chat-input"
      data-state={status}
      data-active-source={active ?? ""}
      className={cn("flex h-full min-h-0 w-full flex-col text-foreground", className)}
    >
      {hasConversation && (
        <div
          ref={transcript}
          data-transcript
          role="region"
          aria-label="Conversation"
          tabIndex={0}
          className="fy-scroll mb-4 min-h-0 flex-1 space-y-6 overflow-y-auto overflow-x-hidden px-1 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {history.map((turn) => (
            <div key={turn.id} className="space-y-3 border-b border-border/50 dark:border-white/[0.07] pb-5">
              <div className="ml-auto flex w-fit max-w-[90%] flex-col items-end gap-1.5">
                {turn.attachedFileName && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 dark:border-white/10 bg-muted/80 dark:bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                    <FileText className="size-3 text-[#0fd4c8]" aria-hidden="true" />
                    {turn.attachedFileName}
                  </span>
                )}
                <div className="rounded-2xl rounded-br-sm bg-muted/80 dark:bg-[#1a2225] border border-border/60 dark:border-white/[0.07] px-3.5 py-2.5 text-[13.5px] leading-5 text-foreground">
                  <p className="break-words">{turn.prompt}</p>
                </div>
              </div>
              <div className="text-[14px] leading-6 text-foreground/90">{turn.answerText}</div>
            </div>
          ))}

          {status !== "idle" && (
            <div>
              <div className="ml-auto flex w-fit max-w-[92%] flex-col items-end gap-1.5">
                {attachedPromptLabel && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 dark:border-white/10 bg-muted/80 dark:bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                    <FileText className="size-3 text-[#0fd4c8]" aria-hidden="true" />
                    {attachedPromptLabel}
                  </span>
                )}
                <div
                  data-question
                  className="w-fit rounded-2xl rounded-br-sm bg-muted/90 dark:bg-[#1a2225] border border-border/60 dark:border-white/[0.08] px-4 py-2.5 text-[13.5px] leading-5 text-foreground"
                >
                  <p className="line-clamp-4 break-words">{prompt}</p>
                </div>
              </div>

              <div data-assistant className="mt-4 min-w-0">
                {(sources.length > 0 || status === "reading") && (
                  <>
                    <button
                      type="button"
                      data-sources-toggle
                      aria-expanded={expanded}
                      aria-controls={`${regionId}-sources`}
                      disabled={status === "reading"}
                      onClick={() => setExpanded(!expanded)}
                      className="flex max-w-full items-center gap-2 rounded-full text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
                    >
                      <BookOpen className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span
                        ref={header}
                        data-shimmer
                        className={
                          status === "reading" && !reduced
                            ? "bg-[linear-gradient(90deg,hsl(var(--muted-foreground))_0%,hsl(var(--muted-foreground))_42%,hsl(var(--foreground))_50%,hsl(var(--muted-foreground))_58%,hsl(var(--muted-foreground))_100%)] bg-[length:250%_100%] bg-clip-text font-medium text-transparent"
                            : "font-medium text-muted-foreground"
                        }
                      >
                        {status === "reading"
                          ? `Reading ${sources.length} ${sources.length === 1 ? "source" : "sources"}`
                          : `${sources.length} ${sources.length === 1 ? "source" : "sources"}`}
                      </span>
                      {status !== "reading" && !expanded && (
                        <span data-source-dots className="ml-1 inline-flex items-center gap-1" aria-hidden="true">
                          {sources.map((source, index) => (
                            <span
                              key={source.id}
                              data-dot={source.id}
                              className={`size-2 rounded-full bg-gradient-to-br transition-transform motion-reduce:transition-none ${TONE_TILE[toneOf(source, index)]} ${active === source.id ? "scale-150" : ""}`}
                            />
                          ))}
                        </span>
                      )}
                      {status !== "reading" && (
                        <ChevronRight
                          className={`size-3.5 text-muted-foreground transition-transform motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                    <ul id={`${regionId}-sources`} data-source-list hidden={!expanded} className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {sources.map((source, index) => {
                        const tone = toneOf(source, index);
                        const highlighted = active === source.id;
                        const progress =
                          source.progress === undefined ? 1 : Math.min(1, Math.max(0, source.progress));
                        return (
                          <li
                            key={source.id}
                            id={`${regionId}-${source.id}`}
                            data-source={source.id}
                            data-progress={progress.toFixed(2)}
                          >
                            <button
                              type="button"
                              onMouseEnter={() => setActive(source.id)}
                              onMouseLeave={() => setActive(null)}
                              onFocus={() => setActive(source.id)}
                              onBlur={() => setActive(null)}
                              onClick={() => onSourceClick?.(source)}
                              className={`flex w-full items-center gap-3 rounded-xl border border-border/70 dark:border-white/[0.08] bg-card dark:bg-[#141a1c] p-2.5 text-left outline-none transition-[transform,box-shadow] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring ${highlighted ? `-translate-y-0.5 ring-2 shadow-md ${TONE_RING[tone]}` : "hover:bg-muted/60 dark:hover:bg-white/[0.04]"}`}
                            >
                              <span
                                className={`flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-[11px] font-bold text-white ${TONE_TILE[tone]}`}
                              >
                                {index + 1}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-medium text-foreground">
                                  {source.title}
                                </span>
                                {source.excerpt && (
                                  <span className="block truncate text-[11px] text-muted-foreground">
                                    {source.excerpt}
                                  </span>
                                )}
                                <span className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
                                  <span className="truncate font-mono">{source.domain ?? "source"}</span>
                                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted dark:bg-white/10" aria-hidden="true">
                                    <span
                                      data-bar
                                      className={`block h-full rounded-full ${TONE_BAR[tone]} transition-[width] duration-500 ease-out motion-reduce:transition-none`}
                                      style={{ width: `${progress * 100}%` }}
                                    />
                                  </span>
                                  <span className="font-mono tabular-nums">
                                    {progress < 1 ? `${Math.round(progress * 100)}%` : "read"}
                                  </span>
                                </span>
                              </span>
                              {(source.url || source.tab) && (
                                <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}

                {(status === "answering" || status === "done") && (
                  <div
                    data-answer
                    role="region"
                    aria-label="Answer"
                    className="mt-4 space-y-2.5 break-words text-[14.5px] leading-7 text-foreground"
                  >
                    <p>
                      {sentences.map((sentence, index) => (
                        <React.Fragment key={index}>
                          {index > 0 ? " " : ""}
                          {sentence.text}
                          {sentence.cite?.map((id) => chip(id, `${index}-${id}`))}
                        </React.Fragment>
                      ))}
                      {status === "answering" && (
                        <span
                          data-cursor
                          className="ml-0.5 inline-block h-3.5 w-1 translate-y-0.5 rounded-full bg-[#0fd4c8] motion-safe:animate-pulse"
                        />
                      )}
                    </p>
                    {answerNote && status === "done" && (
                      <p className="text-[11.5px] leading-4 text-muted-foreground">{answerNote}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sleek Composer Card matching reference */}
      <form
        data-composer
        className="relative mt-auto shrink-0 rounded-[18px] border border-border/80 dark:border-white/[0.11] bg-card dark:bg-[#151b1e] px-4 pt-3.5 pb-3 shadow-[var(--fy-shadow)] transition-colors focus-within:border-[#0fd4c8]/55"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <BotMessageSquare className="size-4 text-foreground/75 dark:text-[#b6d5d3]" aria-hidden="true" />
            {attachedFileName && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-border dark:border-white/10 bg-muted dark:bg-white/[0.08] px-2.5 py-0.5 text-[11.5px] font-medium text-foreground">
                <FileText className="size-3 text-[#0fd4c8]" aria-hidden="true" />
                <span className="max-w-[180px] truncate">{attachedFileName}</span>
                {onRemoveAttachment && (
                  <button
                    type="button"
                    onClick={onRemoveAttachment}
                    aria-label="Remove attached file"
                    className="ml-0.5 rounded hover:text-destructive outline-none"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </span>
            )}
          </div>

          <textarea
            aria-label={hasConversation ? followUpPlaceholder : placeholder}
            placeholder={hasConversation ? followUpPlaceholder : placeholder}
            value={inputValue}
            disabled={disabled}
            rows={2}
            onChange={(event) => changeValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
            className="block min-h-[44px] w-full resize-none border-0 bg-transparent py-1 text-[14.5px] leading-6 tracking-[-0.01em] text-foreground outline-none placeholder:text-muted-foreground/75 focus:ring-0 disabled:opacity-50"
          />
        </div>

        <div className="mt-2.5 flex items-center justify-between border-t border-border/60 dark:border-white/[0.08] pt-2.5">
          <div className="flex items-center gap-2.5">
            {onAttachFile ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt,.json,.md,.tsv,.log"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={disabled || busy}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-border/70 dark:border-white/[0.09] bg-muted/80 dark:bg-white/[0.08] hover:bg-muted dark:hover:bg-white/[0.14] px-3 text-[12px] font-medium text-foreground/90 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <Paperclip className="size-3.5 text-muted-foreground dark:text-slate-300" aria-hidden="true" />
                  <span>Attach file</span>
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <BookOpen className="size-3" aria-hidden="true" />
                <span>Answers cite their sources</span>
              </span>
            )}
          </div>

          {busy && onStop ? (
            <button
              key="stop"
              type="button"
              data-stop
              aria-label="Stop response"
              onClick={onStop}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#0fd4c8] hover:bg-[#19e6da] text-[#051a19] outline-none transition-transform hover:scale-[1.03] active:scale-95 motion-reduce:transform-none motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-[#0fd4c8]"
            >
              <Square className="size-3.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              key="send"
              type="submit"
              data-send
              aria-label="Send prompt"
              disabled={!canSend}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#0fd4c8] hover:bg-[#19e6da] text-[#051a19] outline-none transition-all hover:scale-[1.03] active:scale-95 motion-reduce:transform-none motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-[#0fd4c8] disabled:scale-100 disabled:opacity-60 disabled:saturate-75"
            >
              <ArrowUp className="size-4" strokeWidth={2.25} aria-hidden="true" />
            </button>
          )}
        </div>
      </form>

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-announcement>
        {status === "reading" ? `Reading ${sources.length} sources.` : completed}
      </div>
    </div>
  );
}

export default CitedAnswerChatInput;
