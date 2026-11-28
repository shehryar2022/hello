import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Send, Sparkles, Trash2, X } from 'lucide-react';
import { askEconomyAssistant, type AssistantTurnInput } from '../firebase/api';

interface ChatEntry {
  id: string;
  role: 'user' | 'model';
  text: string;
  isError?: boolean;
}

interface AssistantChatProps {
  uid: string | null;
  countryName: string;
  rank: number;
  onOpenAuth?: () => void;
}

const STARTER_CHIPS = [
  'How do I grow net income faster?',
  'What rank requirement is next?',
  'Which building upgrades pay off best?',
  'How should I balance taxes and happiness?',
] as const;

export const AssistantChat = React.memo(function AssistantChat({
  uid,
  countryName,
  rank,
  onOpenAuth,
}: AssistantChatProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [remainingDaily, setRemainingDaily] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [open, messages.length, busy]);

  useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus();
    }
  }, [open]);

  const sendQuestion = useCallback(
    async (rawText: string) => {
      const q = rawText.trim();
      if (!q || busy) return;

      const userEntry: ChatEntry = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: q,
      };
      const history: AssistantTurnInput[] = messages
        .filter((m) => !m.isError)
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text }));

      setMessages((prev) => [...prev, userEntry]);
      setInput('');
      setBusy(true);

      try {
        const res = await askEconomyAssistant({ question: q, history });
        if (res.ok && res.answer) {
          if (typeof res.remainingDaily === 'number') {
            setRemainingDaily(res.remainingDaily);
          }
          setMessages((prev) => [
            ...prev,
            {
              id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              role: 'model',
              text: res.answer!,
            },
          ]);
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              role: 'model',
              text: res.error || 'Advisor unavailable right now.',
              isError: true,
            },
          ]);
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, messages],
  );

  const handleSubmit = useCallback(
    (ev: React.FormEvent) => {
      ev.preventDefault();
      void sendQuestion(input);
    },
    [input, sendQuestion],
  );

  const handleClear = useCallback(() => {
    setMessages([]);
  }, []);

  return (
    <>
      <button
        type="button"
        className={`ai-fab${open ? ' on' : ''}`}
        data-testid="ai-assistant-toggle"
        aria-expanded={open}
        aria-label={open ? 'Close Economic Advisor' : 'Open Economic Advisor'}
        onClick={() => setOpen((v) => !v)}
      >
        <Sparkles size={15} />
        <span>Advisor</span>
      </button>

      {open && (
        <section
          className="ai-drawer"
          data-testid="ai-assistant-drawer"
          role="dialog"
          aria-label="Economic Advisor"
        >
          <header className="ai-hdr">
            <div className="ai-hdr-title">
              <Sparkles size={16} />
              <div>
                <b>Economic Advisor</b>
                <small>
                  {countryName} · Rank {rank}
                  {remainingDaily !== null ? ` · ${remainingDaily} left today` : ''}
                </small>
              </div>
            </div>
            <div className="ai-hdr-acts">
              {messages.length > 0 && (
                <button
                  type="button"
                  className="ai-icon-btn"
                  aria-label="Clear advisor chat"
                  title="Clear conversation"
                  onClick={handleClear}
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button
                type="button"
                className="ai-icon-btn"
                aria-label="Close advisor"
                title="Close"
                onClick={() => setOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
          </header>

          {!uid && (
            <div className="ai-banner">
              <span>Sign in to sync your nation with the Gemini Economic Advisor.</span>
              {onOpenAuth && (
                <button type="button" onClick={() => { setOpen(false); onOpenAuth(); }}>
                  Sign In
                </button>
              )}
            </div>
          )}

          <div className="ai-msgs" ref={listRef}>
            {messages.length === 0 ? (
              <div className="ai-empty">
                <p>
                  Ask strategy questions grounded in your nation’s buildings, fiscal sliders,
                  research, resources, policies, and rank goals.
                </p>
                <div className="ai-chips">
                  {STARTER_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="ai-chip"
                      disabled={busy}
                      onClick={() => void sendQuestion(chip)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`ai-msg ${m.role === 'user' ? 'user' : 'model'}${m.isError ? ' err' : ''}`}
                >
                  {m.text}
                </div>
              ))
            )}
            {busy && (
              <div className="ai-msg model loading">
                <Loader2 size={14} className="ai-spin" />
                <span>Analyzing nation data…</span>
              </div>
            )}
          </div>

          <form className="ai-form" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              type="text"
              maxLength={500}
              value={input}
              disabled={busy}
              placeholder="Ask about income, ranks, upgrades, policies…"
              aria-label="Ask the Economic Advisor"
              onChange={(ev) => setInput(ev.target.value)}
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="Send question"
              data-testid="ai-assistant-send"
            >
              <Send size={14} />
            </button>
          </form>
        </section>
      )}
    </>
  );
});
