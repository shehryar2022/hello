import React from 'react';
import { Sparkles, X } from 'lucide-react';
import { WHATS_NEW_RELEASES } from '../config';

interface WhatsNewModalProps {
  open: boolean;
  onClose: () => void;
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({ open, onClose }) => {
  if (!open) return null;
  const latest = WHATS_NEW_RELEASES[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#030816]/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="What's New"
    >
      <div className="be-glass w-full max-w-md rounded-3xl overflow-hidden text-[#f3f5f8]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#56a5ff]/25 bg-[#061331]/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl be-clay-icon bg-[#f5b741]/15 flex items-center justify-center text-[#f5b741]">
              <Sparkles size={18} />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-[#f5b741] font-semibold">
                Version {latest.version}
              </div>
              <h3 className="font-[Outfit,sans-serif] text-base font-semibold text-white">
                {latest.title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close What's New"
            className="w-9 h-9 rounded-xl bg-[#0d1f48] hover:brightness-125 border border-[#56a5ff]/25 flex items-center justify-center text-[#9cb8e4]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-3 text-xs text-[#cbdcf5] leading-relaxed">
          <ul className="space-y-2.5 list-disc pl-4">
            {latest.notes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        </div>

        <div className="px-6 py-4 border-t border-[#56a5ff]/20 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="be-gold-btn px-5 py-2.5 font-bold text-sm"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
