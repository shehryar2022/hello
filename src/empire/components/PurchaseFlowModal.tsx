import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Fingerprint,
  Loader2,
  ShieldAlert,
  Wifi,
  X,
} from 'lucide-react';
import { formatCurrency } from '../config';
import { makeId } from '../engine';
import { playApprovedChime, playDeclinedTone, playScanTick, playTapBeep } from '../sound';
import type { CurrencyCode, DigitalReceipt, PurchasePreviewRequest } from '../types';

export interface PurchaseExecutionResult {
  ok: boolean;
  error?: string;
  receipt?: DigitalReceipt;
}

interface PurchaseFlowModalProps {
  request: PurchasePreviewRequest | null;
  playerName: string;
  balances: Record<CurrencyCode, number>;
  soundEnabled: boolean;
  onExecute: (txId: string) => Promise<PurchaseExecutionResult>;
  onRecordDeclined: (txId: string, reason: string, total: number) => Promise<void>;
  onViewReceipt: (receipt: DigitalReceipt) => void;
  onClose: () => void;
}

type Stage = 'agreement' | 'tap' | 'processing' | 'approved' | 'declined';

export const PurchaseFlowModal: React.FC<PurchaseFlowModalProps> = ({
  request,
  playerName,
  balances,
  soundEnabled,
  onExecute,
  onRecordDeclined,
  onViewReceipt,
  onClose,
}) => {
  const [stage, setStage] = useState<Stage>('agreement');
  const [holdPct, setHoldPct] = useState(0);
  const [holding, setHolding] = useState(false);
  const [cardTapped, setCardTapped] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [finalReceipt, setFinalReceipt] = useState<DigitalReceipt | null>(null);
  const txIdRef = useRef<string>('');
  const holdTimerRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);

  useEffect(() => {
    if (request) {
      setStage('agreement');
      setHoldPct(0);
      setHolding(false);
      setCardTapped(false);
      setErrorMsg(null);
      setFinalReceipt(null);
      txIdRef.current = makeId('tx', Date.now());
    }
    return () => {
      if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    };
  }, [request]);

  if (!request) return null;

  const tax = request.tax ?? 0;
  const fees = request.fees ?? 0;
  const discount = request.discount ?? 0;
  // For Currency Exchange, `amount` submitted already includes the 2% deducted tax before conversion;
  // for asset purchases, total = amount + tax + fees - discount.
  const total =
    request.action === 'convert_black'
      ? request.amount
      : Math.max(0, request.amount + tax + fees - discount);
  const available = balances[request.currency] ?? 0;

  const startHold = () => {
    if (stage !== 'agreement') return;
    setHolding(true);
    const startTs = performance.now();
    const durationMs = 1150;
    if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    holdTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - startTs;
      const pct = Math.min(100, Math.round((elapsed / durationMs) * 100));
      setHoldPct(pct);
      if (pct - lastTickRef.current >= 22) {
        lastTickRef.current = pct;
        playScanTick(soundEnabled);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(10);
          } catch {
            // ignore
          }
        }
      }
      if (pct >= 100) {
        if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
        setHolding(false);
        setStage('tap');
      }
    }, 30);
  };

  const stopHold = () => {
    if (holdTimerRef.current) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHolding(false);
    if (stage === 'agreement') {
      setHoldPct(0);
    }
  };

  const handleTapCard = async () => {
    if (stage !== 'tap' || cardTapped) return;
    setCardTapped(true);
    playTapBeep(soundEnabled);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([15, 30, 15]);
      } catch {
        // ignore
      }
    }
    setStage('processing');

    await new Promise((r) => setTimeout(r, 650));

    const res = await onExecute(txIdRef.current);
    if (res.ok) {
      setFinalReceipt(res.receipt || null);
      setStage('approved');
      playApprovedChime(soundEnabled);
    } else {
      const reason = res.error || 'INSUFFICIENT BALANCE';
      setErrorMsg(reason);
      setStage('declined');
      playDeclinedTone(soundEnabled);
      await onRecordDeclined(txIdRef.current, reason, total);
    }
  };

  const canClose = stage !== 'processing';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#030816]/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Purchase Authorization & Payment Terminal"
    >
      <div className="be-glass w-full max-w-md rounded-3xl overflow-hidden text-[#f3f5f8]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#56a5ff]/25 bg-[#061331]/80">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-[#f5b741] font-semibold">
              Business Empire Terminal
            </div>
            <h3 className="font-[Outfit,sans-serif] text-base font-semibold text-white">
              {stage === 'agreement' && 'Purchase Agreement & Biometric Sign'}
              {stage === 'tap' && 'Tap-to-Pay NFC Terminal'}
              {stage === 'processing' && 'Authorizing Settlement…'}
              {stage === 'approved' && 'Transaction Approved'}
              {stage === 'declined' && 'Card Declined'}
            </h3>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cancel purchase"
              className="w-9 h-9 rounded-xl bg-[#0d1f48] hover:brightness-125 border border-[#56a5ff]/25 flex items-center justify-center text-[#9cb8e4]"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {stage === 'agreement' && (
            <>
              <div className="be-clay-card rounded-2xl p-4 space-y-2.5 text-xs">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[#f5b741]">
                      {request.itemCategory}
                    </div>
                    <div className="text-base font-semibold text-white mt-0.5">
                      {request.itemName}
                    </div>
                    <div className="text-[#9cb8e4] mt-0.5">{request.itemDescription}</div>
                  </div>
                </div>

                <div className="border-t border-[#56a5ff]/20 pt-2.5 space-y-1">
                  <div className="flex justify-between text-[#9cb8e4]">
                    <span>Buyer</span>
                    <span className="text-white font-medium">{playerName}</span>
                  </div>
                  <div className="flex justify-between text-[#9cb8e4]">
                    <span>Base Value</span>
                    <span className="font-mono">{formatCurrency(request.amount, request.currency)}</span>
                  </div>
                  <div className="flex justify-between text-[#9cb8e4]">
                    <span>Tax</span>
                    <span className="font-mono">{formatCurrency(tax, request.currency)}</span>
                  </div>
                  <div className="flex justify-between text-[#9cb8e4]">
                    <span>Fees</span>
                    <span className="font-mono">{formatCurrency(fees, request.currency)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold text-white pt-1.5 border-t border-[#56a5ff]/20">
                    <span>Total Due</span>
                    <span className="font-mono text-[#f5b741]">
                      {formatCurrency(total, request.currency)}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-[#8baad8] leading-relaxed">
                By holding the biometric sensor below, you execute this binding in-game contract and proceed to payment settlement. Releasing early cancels signing.
              </p>

              {/* Fingerprint Hold Control */}
              <div className="flex flex-col items-center gap-3 pt-1">
                <button
                  type="button"
                  onPointerDown={startHold}
                  onPointerUp={stopHold}
                  onPointerLeave={stopHold}
                  onPointerCancel={stopHold}
                  onKeyDown={(e) => {
                    if ((e.key === ' ' || e.key === 'Enter') && !holding) {
                      e.preventDefault();
                      startHold();
                    }
                  }}
                  onKeyUp={stopHold}
                  className="be-clay-btn relative w-full min-h-[76px] rounded-2xl bg-[#071534] border border-[#f5b741]/45 flex items-center justify-center gap-3.5 px-5 overflow-hidden select-none"
                >
                  <div
                    className="absolute inset-y-0 left-0 bg-[#d4a84f]/25 transition-[width] duration-75"
                    style={{ width: `${holdPct}%` }}
                  />
                  <Fingerprint
                    size={30}
                    className={`relative z-10 transition-colors ${
                      holdPct > 0 ? 'text-[#d4a84f]' : 'text-[#cbd3df]'
                    }`}
                  />
                  <div className="relative z-10 text-left">
                    <div className="text-sm font-semibold text-white">
                      {holding ? `Authorizing Signature… ${holdPct}%` : 'Hold Fingerprint to Sign Agreement'}
                    </div>
                    <div className="text-[11px] text-[#9aa5b5]">
                      Press & hold until 100%
                    </div>
                  </div>
                </button>
              </div>
            </>
          )}

          {stage === 'tap' && (
            <>
              <div className="rounded-2xl bg-gradient-to-br from-[#1b2232] via-[#121622] to-[#0b0e15] border border-[#d4a84f]/40 p-5 shadow-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-[0.18em] text-[#d4a84f]">
                    BUSINESS EMPIRE BANK
                  </span>
                  <Wifi size={18} className="text-[#d4a84f] rotate-90" />
                </div>
                <div className="flex items-center gap-2 text-xs text-[#a3aebf] font-mono">
                  <CreditCard size={16} className="text-[#cbd3df]" />
                  <span>•••• •••• •••• 4829</span>
                </div>
                <div className="flex items-end justify-between pt-2">
                  <div>
                    <div className="text-[10px] uppercase text-[#8893a5]">Cardholder</div>
                    <div className="text-xs font-medium text-white uppercase">{playerName}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-[#8893a5]">Available</div>
                    <div className="text-sm font-mono font-semibold text-white">
                      {formatCurrency(available, request.currency)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="be-clay-card rounded-2xl p-3.5 flex items-center justify-between text-xs">
                <span className="text-[#9aa5b5]">Terminal Charge</span>
                <span className="font-mono text-sm font-semibold text-[#d4a84f]">
                  {formatCurrency(total, request.currency)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleTapCard()}
                className="be-clay-btn w-full min-h-[52px] bg-[#d4a84f] text-[#090b10] font-semibold text-sm flex items-center justify-center gap-2.5"
              >
                <Wifi size={18} className="rotate-90" />
                <span>Tap Card to Pay</span>
              </button>
            </>
          )}

          {stage === 'processing' && (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 size={38} className="text-[#d4a84f] animate-spin" />
              <div className="text-sm font-semibold text-white">
                Contacting Clearing Terminal…
              </div>
              <div className="text-xs text-[#9aa5b5]">
                Validating balance and generating ownership deed
              </div>
            </div>
          )}

          {stage === 'approved' && (
            <div className="py-4 space-y-4 text-center">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#22c55e]/15 border border-[#22c55e]/40 flex items-center justify-center text-[#4ade80]">
                <CheckCircle2 size={30} />
              </div>
              <div>
                <div className="text-lg font-semibold text-white">Payment Approved</div>
                <div className="text-xs text-[#9aa5b5] mt-1">
                  {request.itemName} settled for {formatCurrency(total, request.currency)}.
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                {finalReceipt && (
                  <button
                    type="button"
                    onClick={() => {
                      const rec = finalReceipt;
                      onClose();
                      onViewReceipt(rec);
                    }}
                    className="be-clay-btn flex-1 min-h-[44px] bg-[#1b2230] text-white text-sm font-medium"
                  >
                    View Ownership Paper
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="be-clay-btn flex-1 min-h-[44px] bg-[#22c55e] text-[#08120c] text-sm font-semibold"
                >
                  Continue
                </button>
              </div>
            </div>
          )}

          {stage === 'declined' && (
            <div className="py-4 space-y-4 text-center">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#e05d5d]/15 border border-[#e05d5d]/45 flex items-center justify-center text-[#f87171]">
                <ShieldAlert size={30} />
              </div>
              <div>
                <div className="text-lg font-semibold text-[#f87171]">
                  {errorMsg === 'INSUFFICIENT BALANCE' ? 'INSUFFICIENT BALANCE' : 'TRANSACTION DECLINED'}
                </div>
                <div className="text-xs text-[#e5a9a9] mt-1">
                  {errorMsg || 'Card declined by terminal.'}
                </div>
                <div className="text-[11px] text-[#8d99ab] mt-2">
                  No money, tax, or daily quota was deducted. A declined record was added to your Receipts history.
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="be-clay-btn w-full min-h-[44px] bg-[#26181c] border border-[#e05d5d]/40 text-white text-sm font-semibold"
              >
                Close Terminal
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
