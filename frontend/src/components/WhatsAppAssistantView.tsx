'use client';

import React, { useState, useEffect, useRef } from 'react';
import { apiWhatsApp } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { useEscapeKey } from '@/lib/useEscapeKey';
import { WhatsAppStatusData, WhatsAppChatMessage } from '@/types';
import { MessageCircleIcon, FileTextIcon, CheckIcon, CloseIcon, BarChartIcon } from './icons';

function renderBotTextWithSvg(text: string) {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('📝')) {
    return (
      <div className="flex items-start gap-1.5">
        <FileTextIcon className="w-3.5 h-3.5 text-[#025033] shrink-0 mt-0.5" />
        <span className="whitespace-pre-line">{trimmed.slice('📝'.length).trimStart()}</span>
      </div>
    );
  }
  if (trimmed.startsWith('❌')) {
    return (
      <div className="flex items-start gap-1.5">
        <CloseIcon className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
        <span className="whitespace-pre-line">{trimmed.slice('❌'.length).trimStart()}</span>
      </div>
    );
  }
  if (trimmed.startsWith('✅')) {
    return (
      <div className="flex items-start gap-1.5">
        <CheckIcon className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
        <span className="whitespace-pre-line">{trimmed.slice('✅'.length).trimStart()}</span>
      </div>
    );
  }
  if (trimmed.startsWith('📊')) {
    return (
      <div className="flex items-start gap-1.5">
        <BarChartIcon className="w-3.5 h-3.5 text-[#025033] shrink-0 mt-0.5" />
        <span className="whitespace-pre-line">{trimmed.slice('📊'.length).trimStart()}</span>
      </div>
    );
  }
  return <div className="whitespace-pre-line">{text}</div>;
}

interface WhatsAppAssistantViewProps {
  onOpenDrawer?: () => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function WhatsAppAssistantView({ onOpenDrawer, showToast }: WhatsAppAssistantViewProps) {
  const { symbol } = useCurrency();
  const [telemetry, setTelemetry] = useState<WhatsAppStatusData | null>(null);
  const [messages, setMessages] = useState<WhatsAppChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [digestModalOpen, setDigestModalOpen] = useState(false);
  const [digestTime, setDigestTime] = useState('09:00');
  const [digestLang, setDigestLang] = useState('English');
  const [savingDigest, setSavingDigest] = useState(false);

  const [sendersModalOpen, setSendersModalOpen] = useState(false);
  const [senderUserId, setSenderUserId] = useState<number | ''>('');
  const [senderPhone, setSenderPhone] = useState('');
  const [savingSender, setSavingSender] = useState(false);

  useEscapeKey(digestModalOpen || sendersModalOpen, () => {
    setDigestModalOpen(false);
    setSendersModalOpen(false);
  });

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const [overviewRes, convRes] = await Promise.all([
        apiWhatsApp.getOverview(),
        apiWhatsApp.getConversation(),
      ]);
      setTelemetry(overviewRes);
      if (overviewRes?.daily_digest?.sends_at) setDigestTime(overviewRes.daily_digest.sends_at);
      if (overviewRes?.daily_digest?.language) setDigestLang(overviewRes.daily_digest.language);
      if (overviewRes?.authorized_senders?.length) {
        setSenderUserId((prev) => {
          if (prev !== '') return prev;
          const first = overviewRes.authorized_senders[0];
          setSenderPhone(first.number === 'Not registered' ? '' : first.number);
          return first.id;
        });
      }
      if (convRes?.messages && convRes.messages.length > 0) {
        setMessages(convRes.messages);
      } else {
        setMessages([]);
      }
    } catch (err: any) {
      if (showToast) showToast(err?.message || 'Failed to load WhatsApp assistant data', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const handleSaveDigest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDigest(true);
    try {
      const { api } = await import('@/lib/api');
      await api.put('/api/whatsapp/settings', { sends_at: digestTime, language: digestLang });
      setDigestModalOpen(false);
      if (showToast) showToast('Daily digest settings saved.', 'success');
      await loadData();
    } catch (err: any) {
      if (showToast) showToast(err?.message || 'Failed to save digest settings', 'error');
    } finally {
      setSavingDigest(false);
    }
  };

  const handleSaveSenderPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!senderUserId || !senderPhone.trim()) return;
    setSavingSender(true);
    try {
      const { api } = await import('@/lib/api');
      await api.put('/api/whatsapp/settings', { sender_user_id: Number(senderUserId), sender_whatsapp: senderPhone.trim() });
      setSendersModalOpen(false);
      if (showToast) showToast('Authorized sender WhatsApp number updated.', 'success');
      await loadData();
    } catch (err: any) {
      if (showToast) showToast(err?.message || 'Failed to update sender number', 'error');
    } finally {
      setSavingSender(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || chatInput).trim();
    if (!text || isSending) return;

    const userMsgId = `usr-${Date.now()}`;
    const userMsg: WhatsAppChatMessage = {
      id: userMsgId,
      sender: 'user',
      text,
      timestamp: 'Just now',
      status: 'delivered',
    };

    setMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setIsSending(true);

    try {
      const res = await apiWhatsApp.simulate(text);
      if (res.replies && res.replies.length > 0) {
        for (let i = 0; i < res.replies.length; i++) {
          const replyText = res.replies[i];
          const isDraftCard =
            replyText.includes('Draft entry ready:') ||
            replyText.includes('এই এন্ট্রিটি ড্রাফট করা হয়েছে:');
          const botMsg: WhatsAppChatMessage = {
            id: `bot-${Date.now()}-${i}`,
            sender: 'bot',
            text: replyText,
            timestamp: 'Just now',
            draft_card: isDraftCard && res.pending_draft ? {
              head: res.pending_draft.head_label || res.pending_draft.head,
              amount: res.pending_draft.amount_taka,
              date: res.pending_draft.date,
              status: 'pending',
            } : undefined,
          };
          setMessages((prev) => [...prev, botMsg]);
        }
      }
      // Refresh telemetry & logs
      const updatedOverview = await apiWhatsApp.getOverview();
      setTelemetry(updatedOverview);
    } catch (err: any) {
      if (showToast) showToast(err?.message || 'Failed to simulate WhatsApp message', 'error');
    } finally {
      setIsSending(false);
    }
  };

  const handleQuickChip = (chipText: string) => {
    handleSendMessage(chipText);
  };

  const businessNumber = telemetry?.connection?.business_number || 'Not connected';
  const lastMessageIn = telemetry?.connection?.last_message_in || 'None';
  const ledgerSync = telemetry?.ledger_last_synced || 'Recently';

  const isConnected = (telemetry?.connection as any)?.connected !== false && businessNumber !== 'Not connected';

  if (loading && !telemetry) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-400 text-sm">
        Connecting to WhatsApp assistant...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 w-full pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 gap-4 border-b border-slate-200/80">
        <div className="flex flex-col">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">WhatsApp assistant</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isConnected ? 'Connected' : 'Ready'} · last message received {lastMessageIn} · ledger last synced {ledgerSync}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => handleSendMessage(`packaging ${symbol.trim() || '$'}45`)}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-3.5 py-2 rounded-xl text-xs font-semibold shadow-sm transition"
          >
            Send a test message
          </button>
          <button
            onClick={() => (onOpenDrawer ? onOpenDrawer() : setDigestModalOpen(true))}
            className="bg-[#062E1F] hover:bg-[#0B3B28] text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-sm transition"
          >
            Assistant settings
          </button>
        </div>
      </div>

      {/* 2-Column Split: Conversation Simulator (Left) + Controls & Telemetry (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: 2-Way Simulator (~48% width / col-span-6) */}
        <div className="lg:col-span-6 flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col h-[680px]">
            {/* Chat Stream Header */}
            <div className="p-3.5 bg-[#062E1F] text-white flex items-center justify-between border-b border-[#0A3725]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[#166534] flex items-center justify-center font-bold text-xs text-white">
                  WA
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-bold">{businessNumber}</span>
                  <span className="text-[10px] text-[#8CAFA0]">Live WhatsApp conversation stream</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#0B3828] text-[10px] text-[#22C55E] border border-[#166534]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse" />
                <span>Live</span>
              </div>
            </div>

            {/* Conversation Feed */}
            <div className="flex-1 p-4 overflow-y-auto bg-muted/40 dark:bg-[#141414] flex flex-col gap-3">
              {messages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-muted-foreground">
                  <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-2 text-foreground">
                    <MessageCircleIcon className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-semibold text-foreground">No WhatsApp messages yet</p>
                  <p className="text-[11px] text-muted-foreground mt-1 max-w-xs">
                    Type a message or click a quick chip below to draft an entry.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.sender === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col max-w-[85%] ${isUser ? 'self-end items-end' : 'self-start items-start'}`}
                    >
                      <div
                        className={`p-3 rounded-2xl text-xs leading-relaxed shadow-sm ${
                          isUser
                            ? 'bg-[#DCF8C6] text-slate-900 rounded-tr-none'
                            : 'bg-card text-foreground rounded-tl-none border border-border'
                        }`}
                      >
                        {/* Structured Draft Card if present */}
                        {msg.draft_card && (
                          <div className="mb-2 p-2.5 rounded-xl bg-muted/60 border border-border text-xs flex flex-col gap-1">
                            <div className="flex justify-between font-medium gap-3">
                              <span className="text-muted-foreground">Type:</span>
                              <span className="font-bold text-foreground">Expense — {msg.draft_card.head}</span>
                            </div>
                            <div className="flex justify-between font-medium gap-3">
                              <span className="text-muted-foreground">Amount:</span>
                              <span className="font-bold font-mono tabular-nums text-foreground">
                                {symbol.trim()}{Number(msg.draft_card.amount || 0).toLocaleString('en-US')}
                              </span>
                            </div>
                            <div className="flex justify-between font-medium gap-3">
                              <span className="text-muted-foreground">Date:</span>
                              <span className="text-foreground/90">{msg.draft_card.date}</span>
                            </div>
                            <div className="mt-1 pt-1 border-t border-border text-[11px] font-semibold text-muted-foreground flex justify-between">
                              <span>Confirm entry?</span>
                              <span className="text-emerald-600 dark:text-emerald-400">Yes / No</span>
                            </div>
                          </div>
                        )}

                        {isUser ? (
                          <div className="whitespace-pre-line">{msg.text}</div>
                        ) : (
                          renderBotTextWithSvg(msg.text)
                        )}
                      </div>
                      <span className="text-[10px] text-muted-foreground mt-1 px-1">{msg.timestamp}</span>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Response Chips */}
            <div className="p-2 bg-muted/60 border-t border-border flex items-center gap-1.5 overflow-x-auto text-[11px]">
              <span className="text-muted-foreground px-1 font-semibold text-[10px] shrink-0">Quick chips:</span>
              <button
                type="button"
                onClick={() => handleQuickChip(`packaging ${symbol.trim() || '$'}45`)}
                className="px-2.5 py-1 rounded-full bg-card hover:bg-muted text-foreground border border-border whitespace-nowrap shadow-sm"
              >
                {`packaging ${symbol.trim() || '$'}45`}
              </button>
              <button
                type="button"
                onClick={() => handleQuickChip('salary 1500')}
                className="px-2.5 py-1 rounded-full bg-card hover:bg-muted text-foreground border border-border whitespace-nowrap shadow-sm"
              >
                salary 1500
              </button>
              <button
                type="button"
                onClick={() => handleQuickChip('Yes')}
                className="px-2.5 py-1 rounded-full bg-[#E6F7EF] hover:bg-emerald-100 text-[#025033] font-bold border border-[#CAE4D8] whitespace-nowrap shadow-sm"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => handleQuickChip('No')}
                className="px-2.5 py-1 rounded-full bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold border border-rose-200 whitespace-nowrap shadow-sm"
              >
                No
              </button>
              <button
                type="button"
                onClick={() => handleQuickChip("Today's summary")}
                className="px-2.5 py-1 rounded-full bg-card hover:bg-muted text-foreground border border-border whitespace-nowrap shadow-sm"
              >
                Today&apos;s summary
              </button>
            </div>

            {/* Chat Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="p-3 bg-card border-t border-border flex items-center gap-2"
            >
              <input
                type="text"
                placeholder={`Type a message (e.g. packaging ${symbol.trim() || '$'}45 or summary)...`}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                className="flex-1 text-xs px-3.5 py-2.5 border border-border rounded-xl bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                type="submit"
                disabled={isSending || !chatInput.trim()}
                className="px-4 py-2.5 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-40 transition"
              >
                {isSending ? 'Sending...' : 'Send'}
              </button>
            </form>

            {/* Footnote */}
            <div className="p-2.5 bg-muted/40 border-t border-border text-[10px] text-muted-foreground text-center leading-tight">
              Nothing is written to the ledger until the merchant answers. A message with no reply stays a draft and is listed here as waiting.
            </div>
          </div>
        </div>

        {/* Right Column: Controls, Senders & Confirmation Log (~52% width / col-span-6) */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          {/* Top 2 Cards: Connection & Daily Digest */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Card 1: Connection */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">Connection</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  isConnected
                    ? 'bg-[#E6F7EF] text-[#025033] border-[#CAE4D8]'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}>
                  {isConnected ? 'Connected' : 'Pending'}
                </span>
              </div>
              <div className="flex flex-col gap-1 text-xs pt-1">
                <div className="flex justify-between py-0.5 border-b border-slate-100">
                  <span className="text-slate-500">Business number:</span>
                  <span className="font-semibold font-mono tabular-nums text-slate-800">{businessNumber}</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-100">
                  <span className="text-slate-500">Last message in:</span>
                  <span className="font-semibold text-slate-800">{lastMessageIn}</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-100">
                  <span className="text-slate-500">Failed sends, 30 days:</span>
                  <span className="font-semibold font-mono tabular-nums text-slate-800">{telemetry?.connection?.failed_sends_30d ?? 0}</span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-500">Entries created this month:</span>
                  <span className="font-bold font-mono tabular-nums text-slate-900">{telemetry?.connection?.entries_created_this_month ?? 0}</span>
                </div>
              </div>
            </div>

            {/* Card 2: Daily digest */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">Daily digest</span>
                <button
                  type="button"
                  onClick={() => setDigestModalOpen(true)}
                  className="text-xs font-semibold text-[#062E1F] hover:underline"
                >
                  Change
                </button>
              </div>
              <div className="flex flex-col gap-1 text-xs pt-1">
                <div className="flex justify-between py-0.5 border-b border-slate-100">
                  <span className="text-slate-500">Sends at:</span>
                  <span className="font-semibold font-mono tabular-nums text-slate-800">{telemetry?.daily_digest?.sends_at ?? '—'} · {(telemetry?.daily_digest as any)?.timezone ?? 'UTC'}</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-100">
                  <span className="text-slate-500">Language:</span>
                  <span className="font-semibold text-slate-800">{telemetry?.daily_digest?.language ?? '—'}</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-100">
                  <span className="text-slate-500">Contains:</span>
                  <span className="font-semibold text-slate-800 truncate max-w-[130px]">{telemetry?.daily_digest?.contains ?? "Daily summary"}</span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-500">Last sent:</span>
                  <span className="font-semibold text-slate-800">{telemetry?.daily_digest?.last_sent ?? 'None'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Card 3: Who may send entries */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="text-xs font-bold text-slate-800">Who may send entries</span>
                <span className="text-[11px] text-slate-500">A number not on this list gets a polite refusal and nothing is recorded</span>
              </div>
              <button
                type="button"
                onClick={() => setSendersModalOpen(true)}
                className="text-xs font-semibold text-[#062E1F] hover:underline shrink-0"
              >
                Manage
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] font-bold text-slate-400">
                    <th className="py-2 px-3">PERSON</th>
                    <th className="py-2 px-3">NUMBER</th>
                    <th className="py-2 px-3">MAY SEND</th>
                    <th className="py-2 px-3 text-right">NEEDS CONFIRMATION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-normal">
                  {(telemetry?.authorized_senders && telemetry.authorized_senders.length > 0) ? (
                    telemetry.authorized_senders.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-semibold text-slate-800">
                          {u.person} <span className="text-[10px] text-slate-400 font-normal">({u.role})</span>
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-500">{u.number}</td>
                        <td className="py-2 px-3 text-slate-600 truncate max-w-[150px]">{u.may_send}</td>
                        <td className="py-2 px-3 text-right font-medium text-slate-800">{u.needs_confirmation}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-slate-400">
                        No authorized senders found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Card 4: Confirmation log */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="text-xs font-bold text-slate-800">Confirmation log</span>
                <span className="text-[11px] text-slate-500">What was said, what we understood, and what the merchant answered</span>
              </div>
              <span className="text-[10px] font-semibold text-slate-400">Kept for 24 months</span>
            </div>

            <div className="overflow-x-auto max-h-[220px]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] font-bold text-slate-400">
                    <th className="py-2 px-3">WHEN</th>
                    <th className="py-2 px-3">WHAT WAS SAID</th>
                    <th className="py-2 px-3">WHAT WE UNDERSTOOD</th>
                    <th className="py-2 px-3 text-right">ANSWER</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-normal">
                  {(telemetry?.confirmation_log && telemetry.confirmation_log.length > 0) ? (
                    telemetry.confirmation_log.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">{log.when}</td>
                        <td className="py-2 px-3 font-medium text-slate-800 truncate max-w-[120px]">{log.what_was_said}</td>
                        <td className="py-2 px-3 text-slate-600 truncate max-w-[140px]">{log.what_we_understood}</td>
                        <td className="py-2 px-3 text-right">
                          {log.answer === 'confirmed' ? (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              Confirmed
                            </span>
                          ) : log.answer === 'rejected' ? (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-800 border border-rose-200">
                              Rejected
                            </span>
                          ) : (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              Waiting
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="py-4 text-center text-slate-400">
                        No confirmation logs recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[10px] text-slate-500 leading-tight">
              A message describing a courier return does not write a return — those come from the courier API only, to prevent double counting.
            </div>
          </div>
        </div>
      </div>

      {/* Daily Digest Modal */}
      {digestModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDigestModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">Daily digest schedule</h3>
                <p className="text-xs text-slate-500">Choose when and in which language your store summary arrives</p>
              </div>
              <button
                type="button"
                onClick={() => setDigestModalOpen(false)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDigest} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Send time ({(telemetry?.daily_digest as any)?.timezone ?? 'UTC'})</label>
                <input
                  type="time"
                  required
                  value={digestTime}
                  onChange={(e) => setDigestTime(e.target.value)}
                  className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Digest language</label>
                <select
                  value={digestLang}
                  onChange={(e) => setDigestLang(e.target.value)}
                  className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="English">English</option>
                  <option value="বাংলা">বাংলা (Bengali)</option>
                </select>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDigestModalOpen(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDigest}
                  className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50"
                >
                  {savingDigest ? 'Saving...' : 'Save digest settings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Authorized Senders Modal */}
      {sendersModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSendersModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">Manage authorized WhatsApp senders</h3>
                <p className="text-xs text-slate-500">Assign or update the registered WhatsApp number for a team member</p>
              </div>
              <button
                type="button"
                onClick={() => setSendersModalOpen(false)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSenderPhone} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">Team member</label>
                <select
                  value={senderUserId}
                  onChange={(e) => {
                    const id = e.target.value ? Number(e.target.value) : '';
                    setSenderUserId(id);
                    const found = telemetry?.authorized_senders?.find((s) => s.id === id);
                    setSenderPhone(found && found.number !== 'Not registered' ? found.number : '');
                  }}
                  className="text-xs px-3 py-2 border border-slate-200 rounded-xl bg-white"
                >
                  {(telemetry?.authorized_senders || []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.person} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-slate-700">WhatsApp phone number</label>
                <input
                  type="text"
                  required
                  placeholder="+1 555-014-8820"
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  className="text-xs px-3 py-2 border border-slate-200 rounded-xl font-mono"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSendersModalOpen(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSender || !senderUserId}
                  className="px-4 py-2 bg-[#062E1F] hover:bg-[#0B3B28] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50"
                >
                  {savingSender ? 'Saving...' : 'Update number'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
