import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Send,
  Trash2,
  ClipboardPlus,
  FileText,
  BookOpen,
  ListChecks,
  AlertCircle,
  KeyRound,
  ExternalLink,
} from 'lucide-react';
import type { GeminiChatMessage, PdfSectionItem } from '../types';
import { apiUrl } from '../lib/apiBase';
import { streamGeminiFirebase } from '../lib/geminiFirebase';
import {
  GEMINI_KEY_URL,
  clearGeminiKey,
  getStoredGeminiKey,
  saveGeminiKey,
  streamGeminiDirect,
  useDirectGemini,
} from '../lib/geminiDirect';

interface AskGeminiPanelProps {
  docName: string;
  currentPage: number;
  totalPages: number;
  activeSection: PdfSectionItem | null;
  flatSections: PdfSectionItem[];
  pageTexts: Record<number, string>;
  hasDocument: boolean;
  onJumpToPage: (page: number) => void;
  onSendToNotepad: (text: string) => void;
}

const QUICK_PROMPTS = [
  {
    id: 'summarize-page',
    label: 'Summarize Page',
    icon: FileText,
    prompt: 'Summarize the key points on the current page clearly in 3-5 bullet points.',
  },
  {
    id: 'explain-section',
    label: 'Explain Section',
    icon: BookOpen,
    prompt: 'Explain the main concepts and purpose of the current section in plain language.',
  },
  {
    id: 'action-items',
    label: 'Key Takeaways',
    icon: ListChecks,
    prompt: 'List the most important takeaways, definitions, or action items from this part of the PDF.',
  },
];

export const AskGeminiPanel: React.FC<AskGeminiPanelProps> = ({
  docName,
  currentPage,
  totalPages,
  activeSection,
  flatSections,
  pageTexts,
  hasDocument,
  onJumpToPage,
  onSendToNotepad,
}) => {
  const [messages, setMessages] = useState<GeminiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Windows/Android apps have no server: each person uses their own Gemini API key.
  const direct = useDirectGemini();
  const [apiKey, setApiKey] = useState<string>(() => (direct ? getStoredGeminiKey() : ''));
  const [keyDraft, setKeyDraft] = useState('');
  const [editingKey, setEditingKey] = useState(false);
  const needsKey = direct && editingKey;

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const buildDocExcerpt = (): string => {
    const start = Math.max(1, currentPage - 1);
    const end = Math.min(totalPages, currentPage + 2);
    const chunks: string[] = [];
    for (let p = start; p <= end; p++) {
      if (p === currentPage) continue;
      const txt = pageTexts[p]?.trim();
      if (txt) {
        chunks.push(`[Page ${p}]\n${txt.slice(0, 3200)}`);
      }
    }
    return chunks.join('\n\n');
  };

  const handleAsk = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || isStreaming) return;

    const userMsg: GeminiChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text: trimmed,
      createdAt: Date.now(),
    };
    const assistantId = crypto.randomUUID();
    const assistantPlaceholder: GeminiChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      createdAt: Date.now(),
    };

    const historyPayload = messages
      .filter((m) => !m.isError && m.text.trim())
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const outlineSummary = flatSections
        .slice(0, 40)
        .map((s) => `${'  '.repeat(s.level)}- ${s.title} (Page ${s.page})`)
        .join('\n');

      const requestBody = {
        question: trimmed,
        docName: hasDocument ? docName : '',
        currentPage: hasDocument ? currentPage : null,
        totalPages: hasDocument ? totalPages : null,
        activeSection: activeSection ? `${activeSection.title} (Page ${activeSection.page})` : '',
        outlineSummary,
        pageText: hasDocument ? pageTexts[currentPage] || '' : '',
        docExcerpt: hasDocument ? buildDocExcerpt() : '',
        history: historyPayload,
      };

      if (direct) {
        let accumulatedDirect = '';
        const onDelta = (delta: string) => {
          accumulatedDirect += delta;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, text: accumulatedDirect } : m)),
          );
        };
        // Own key if the user added one, otherwise Firebase AI Logic (no key needed).
        if (apiKey) {
          await streamGeminiDirect(requestBody, apiKey, controller.signal, onDelta);
        } else {
          await streamGeminiFirebase(requestBody, controller.signal, onDelta);
        }
        return;
      }

      const response = await fetch(apiUrl('/api/gemini/ask'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(requestBody),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || contentType.includes('application/json')) {
        const errData = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Request failed (${response.status})`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Streaming response unavailable.');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const chunk of parts) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const payload = JSON.parse(jsonStr) as {
              delta?: string;
              error?: string;
              done?: boolean;
            };
            if (payload.error) {
              throw new Error(payload.error);
            }
            if (payload.delta) {
              accumulated += payload.delta;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, text: accumulated } : m)),
              );
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
              throw parseErr;
            }
          }
        }
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      const errMsg =
        err instanceof Error ? err.message : 'Unable to reach Ask Gemini. Please try again.';
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, text: errMsg, isError: true } : m)),
      );
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  // Render text with clickable Blue [Page N] navigation links
  const renderMessageContent = (text: string) => {
    const parts = text.split(/(\[Page\s+\d+\])/gi);
    return parts.map((part, i) => {
      const match = part.match(/^\[Page\s+(\d+)\]$/i);
      if (match && hasDocument) {
        const target = Number(match[1]);
        return (
          <button
            key={i}
            type="button"
            onClick={() => onJumpToPage(target)}
            className="sketch-btn-sm btn-blue mx-0.5 inline-flex items-center px-1.5 py-0.5 font-mono text-[11px] font-bold"
          >
            Page {target}
          </button>
        );
      }
      return <React.Fragment key={i}>{part}</React.Fragment>;
    });
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* Sub-header context line */}
      <div className="flex items-center justify-between border-b border-[var(--border-ink)] px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--primary-red)]" />
            <span className="font-display text-sm font-bold text-[var(--ink)]">Ask Gemini</span>
          </div>
          <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            {hasDocument
              ? `${docName} · Page ${currentPage}/${totalPages}${activeSection ? ` · ${activeSection.title}` : ''}`
              : 'Open a PDF or ask any reading question'}
          </p>
        </div>

        {direct && !editingKey && (
          <button
            type="button"
            onClick={() => {
              setKeyDraft('');
              setEditingKey(true);
            }}
            title={apiKey ? 'Change Gemini API key' : 'Use your own Gemini API key'}
            className="sketch-btn-sm btn-paper mr-1.5 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold"
          >
            <KeyRound className="h-3 w-3" />
            {apiKey ? 'Change key' : 'Use own key'}
          </button>
        )}

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              setMessages([]);
              setIsStreaming(false);
            }}
            title="Clear conversation"
            className="sketch-btn-sm btn-red p-1.5"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {needsKey && (
        <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-5 py-6 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--primary-yellow)] text-[var(--primary-yellow-ink)]">
            <KeyRound className="h-5 w-5" />
          </div>
          <p className="font-display text-sm font-bold text-[var(--ink)]">Use your own Gemini key</p>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[var(--ink-muted)]">
            Optional. Without a key, Ask Gemini uses the app's shared free allowance. With your own free
            key it uses your own limits. The key stays on this device and is only ever sent to Google.
          </p>
          <a
            href={GEMINI_KEY_URL}
            target="_blank"
            rel="noreferrer"
            className="sketch-btn-sm btn-blue mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold"
          >
            Get a free key
            <ExternalLink className="h-3 w-3" />
          </a>
          <form
            className="mt-4 flex w-full max-w-xs flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmedKey = keyDraft.trim();
              if (!trimmedKey) return;
              saveGeminiKey(trimmedKey);
              setApiKey(trimmedKey);
              setKeyDraft('');
              setEditingKey(false);
            }}
          >
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              placeholder="Paste your Gemini API key"
              className="sketch-input px-3 py-2 text-xs font-medium outline-none"
            />
            <button
              type="submit"
              disabled={!keyDraft.trim()}
              className="sketch-btn btn-red px-3 py-2 text-xs font-bold disabled:opacity-40"
            >
              Save key
            </button>
            <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingKey(false)}
                  className="sketch-btn-sm btn-paper flex-1 px-2 py-1.5 text-[11px] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearGeminiKey();
                    setApiKey('');
                    setEditingKey(false);
                  }}
                  className="sketch-btn-sm btn-paper flex-1 px-2 py-1.5 text-[11px] font-semibold"
                >
                  Remove key
                </button>
              </div>
          </form>
        </div>
      )}

      {/* Quick PDF Action Buttons */}
      {!needsKey && hasDocument && (
        <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-ink)] bg-[var(--bg-canvas)] px-3 py-2.5">
          {QUICK_PROMPTS.map((q) => {
            const Icon = q.icon;
            return (
              <button
                key={q.id}
                type="button"
                disabled={isStreaming}
                onClick={() => handleAsk(q.prompt)}
                className="sketch-btn-sm btn-paper inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <Icon className="h-3 w-3 text-[var(--primary-blue)]" />
                {q.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Message Stream */}
      {!needsKey && (
      <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-3 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--primary-yellow)] text-[var(--primary-yellow-ink)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <p className="font-display text-sm font-bold text-[var(--ink)]">
              Read faster with Ask Gemini
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              {hasDocument
                ? 'Ask questions about the current page, active section, or full document. Page references become clickable jump links, and you can send any answer straight to your Notepad.'
                : 'Open a PDF from your Library or Google Drive to ask grounded questions about any page or section, or ask a general question right here.'}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                <div
                  className="max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap"
                  style={{
                    backgroundColor: isUser
                      ? 'var(--primary-blue)'
                      : msg.isError
                        ? 'var(--primary-red-soft)'
                        : 'var(--bg-canvas)',
                    color: isUser
                      ? 'var(--primary-blue-ink)'
                      : msg.isError
                        ? 'var(--primary-red)'
                        : 'var(--ink)',
                  }}
                >
                  {msg.isError && (
                    <div className="mb-1 flex items-center gap-1.5 font-bold">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Error</span>
                    </div>
                  )}
                  {msg.text ? (
                    renderMessageContent(msg.text)
                  ) : (
                    <span className="font-semibold text-[var(--primary-blue)]">Thinking...</span>
                  )}
                </div>

                {!isUser && !msg.isError && msg.text && !isStreaming && (
                  <button
                    type="button"
                    onClick={() => {
                      onSendToNotepad(msg.text);
                      setCopiedId(msg.id);
                      window.setTimeout(() => {
                        setCopiedId((prev) => (prev === msg.id ? null : prev));
                      }, 1800);
                    }}
                    className="sketch-btn-sm btn-yellow mt-2 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold"
                  >
                    <ClipboardPlus className="h-3 w-3" />
                    {copiedId === msg.id ? 'Added to Notepad' : 'Add to Notepad'}
                  </button>
                )}
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>
      )}

      {/* Composer */}
      {!needsKey && (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAsk(input);
        }}
        className="border-t border-[var(--border-ink)] bg-[var(--bg-canvas)] p-3"
      >
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleAsk(input);
              }
            }}
            rows={2}
            placeholder={
              hasDocument ? `Ask Gemini about Page ${currentPage}...` : 'Ask Gemini anything...'
            }
            className="sketch-input flex-1 resize-none px-3 py-2 text-xs font-medium outline-none"
          />
          <button
            type="submit"
            disabled={isStreaming || !input.trim()}
            title="Send to Gemini"
            className="sketch-btn btn-red flex h-10 w-10 shrink-0 items-center justify-center disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
      )}
    </div>
  );
};
