import React from 'react';
import { X } from 'lucide-react';
import type { ToastNotice } from '../useEmpireGame';

interface ToastBarProps {
  toasts: ToastNotice[];
  onDismiss: (id: string) => void;
  mobile?: boolean;
  offsetForPhone?: boolean;
}

export const ToastBar: React.FC<ToastBarProps> = ({
  toasts,
  onDismiss,
  mobile = false,
  offsetForPhone = false,
}) => {
  if (toasts.length === 0) return null;
  return (
    <div
      className={`fixed z-[90] flex flex-col gap-2 pointer-events-none ${
        mobile
          ? 'left-3 right-3 bottom-20'
          : offsetForPhone
            ? 'right-[380px] bottom-6 w-80'
            : 'right-6 bottom-6 w-80'
      }`}
      aria-live="polite"
    >
      {toasts.map((t) => {
        const toneClass =
          t.tone === 'success'
            ? 'bg-[#12211a] border-[#22c55e]/35 text-[#dcfce7]'
            : t.tone === 'error'
              ? 'bg-[#251316] border-[#e05d5d]/40 text-[#fde2e2]'
              : 'bg-[#151a24] border-[#d4a84f]/35 text-[#f3f5f8]';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-sm shadow-2xl ${toneClass}`}
          >
            <span className="leading-snug">{t.text}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-current opacity-60 hover:opacity-100 shrink-0"
            >
              <X size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
