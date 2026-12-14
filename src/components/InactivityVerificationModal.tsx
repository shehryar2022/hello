import React, { useEffect, useRef, useState } from 'react';
import { PauseCircle, ShieldCheck } from 'lucide-react';

interface InactivityVerificationModalProps {
  code: string;
  saveError?: string | null;
  onVerify: (candidate: string) => boolean;
}

export function InactivityVerificationModal({
  code,
  saveError,
  onVerify,
}: InactivityVerificationModalProps) {
  const [enteredCode, setEnteredCode] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setEnteredCode('');
    inputRef.current?.focus();
  }, [code]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const accepted = onVerify(enteredCode);
    if (!accepted) {
      setEnteredCode('');
      setError('That code did not match. A new code has been generated. Try again.');
      inputRef.current?.focus();
      return;
    }
    setError('');
  };

  return (
    <div
      className="inactivity-verification-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inactivity-verification-title"
      aria-describedby="inactivity-verification-description"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') event.preventDefault();
        if (event.key === 'Tab') {
          const active = document.activeElement;
          if (event.shiftKey && active === inputRef.current) {
            event.preventDefault();
            buttonRef.current?.focus();
          } else if (!event.shiftKey && active === buttonRef.current) {
            event.preventDefault();
            inputRef.current?.focus();
          }
        }
      }}
    >
      <section className="inactivity-verification-card">
        <div className="inactivity-verification-icon" aria-hidden="true">
          <PauseCircle size={27} />
        </div>
        <div className="inactivity-verification-eyebrow">GAME PAUSED</div>
        <h2 id="inactivity-verification-title">Still there?</h2>
        <p id="inactivity-verification-description">
          The game paused after two minutes of inactivity. Enter the six-character code below to
          continue. You are still logged in.
        </p>

        <div className="inactivity-verification-code" aria-label={`Verification code: ${code}`}>
          {code.split('').map((character, index) => (
            <span key={`${character}-${index}`}>{character}</span>
          ))}
        </div>

        <form className="inactivity-verification-form" onSubmit={handleSubmit}>
          <label htmlFor="inactivity-verification-input">Enter the code shown above</label>
          <input
            ref={inputRef}
            id="inactivity-verification-input"
            type="text"
            value={enteredCode}
            onChange={(event) => {
              setEnteredCode(event.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6));
              if (error) setError('');
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={6}
            placeholder="ENTER CODE"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'inactivity-verification-error' : undefined}
          />
          {error && (
            <div id="inactivity-verification-error" className="inactivity-verification-error" role="alert">
              {error}
            </div>
          )}
          {saveError && (
            <div className="inactivity-verification-save-note" role="status">
              Your progress was saved locally. Cloud sync will retry when the connection is available.
            </div>
          )}
          <button ref={buttonRef} type="submit" disabled={enteredCode.length !== 6}>
            <ShieldCheck size={17} /> Verify and resume
          </button>
        </form>
        <div className="inactivity-verification-footnote">Your session will not be logged out for inactivity.</div>
      </section>
    </div>
  );
}
