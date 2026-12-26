import React from 'react';
import { CheckCircle2, FileCheck2, ShieldAlert, X } from 'lucide-react';
import { formatCurrency } from '../config';
import type { DigitalReceipt } from '../types';

interface DocumentViewerModalProps {
  receipt: DigitalReceipt | null;
  onClose: () => void;
}

export const DocumentViewerModal: React.FC<DocumentViewerModalProps> = ({ receipt, onClose }) => {
  if (!receipt) return null;
  const approved = receipt.status === 'approved';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#030816]/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Official Ownership Document"
    >
      <div className="be-glass w-full max-w-lg rounded-3xl overflow-hidden text-[#f3f5f8]">
        {/* Header Band */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#56a5ff]/25 bg-[#061331]/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl be-clay-icon bg-[#f5b741]/15 flex items-center justify-center text-[#f5b741]">
              <FileCheck2 size={18} />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-[#f5b741] font-semibold">
                Business Empire — By Downfall
              </div>
              <h3 className="font-[Outfit,sans-serif] text-base font-semibold text-white">
                {approved ? 'Official Ownership Deed & Receipt' : 'Declined Transaction Record'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document"
            className="w-9 h-9 rounded-xl bg-[#0d1f48] hover:brightness-125 border border-[#56a5ff]/25 flex items-center justify-center text-[#9cb8e4]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Document Body */}
        <div className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
          <div
            className={`flex items-center justify-between rounded-2xl px-4 py-3 border ${
              approved
                ? 'bg-[#22c55e]/10 border-[#22c55e]/30 text-[#4ade80]'
                : 'bg-[#e05d5d]/10 border-[#e05d5d]/30 text-[#f87171]'
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              {approved ? <CheckCircle2 size={18} /> : <ShieldAlert size={18} />}
              <span>{approved ? 'SETTLEMENT APPROVED' : 'TRANSACTION DECLINED'}</span>
            </div>
            <span className="font-mono text-xs">{receipt.docId}</span>
          </div>

          {!approved && receipt.failureReason && (
            <div className="rounded-xl bg-[#2a1518] border border-[#e05d5d]/35 px-4 py-2.5 text-xs text-[#f4b6b6]">
              Reason: {receipt.failureReason} (No funds deducted)
            </div>
          )}

          <div className="be-clay-card rounded-2xl p-4 space-y-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#909cae]">
                  {receipt.itemCategory}
                </div>
                <div className="text-base font-semibold text-white mt-0.5">{receipt.itemName}</div>
                <div className="text-xs text-[#a3aebf] mt-1">{receipt.itemDescription}</div>
              </div>
            </div>

            <div className="border-t border-white/10 pt-3 grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
              <div>
                <div className="text-[#8893a5]">Transaction ID</div>
                <div className="font-mono text-[#e5e9f0] break-all">{receipt.txId}</div>
              </div>
              <div>
                <div className="text-[#8893a5]">Date & Time</div>
                <div className="text-[#e5e9f0]">{new Date(receipt.tsMs).toLocaleString()}</div>
              </div>
              <div>
                <div className="text-[#8893a5]">Buyer Account</div>
                <div className="text-[#e5e9f0] font-medium">{receipt.buyerName}</div>
              </div>
              <div>
                <div className="text-[#8893a5]">Signature Status</div>
                <div className="text-[#e5e9f0] capitalize">
                  {receipt.signatureStatus.replace(/_/g, ' ')}
                </div>
              </div>
            </div>

            <div className="border-t border-white/10 pt-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-[#a3aebf]">
                <span>Base Price</span>
                <span className="font-mono">{formatCurrency(receipt.amount, receipt.currency)}</span>
              </div>
              <div className="flex justify-between text-[#a3aebf]">
                <span>Tax</span>
                <span className="font-mono">{formatCurrency(receipt.tax, receipt.currency)}</span>
              </div>
              <div className="flex justify-between text-[#a3aebf]">
                <span>Processing Fees</span>
                <span className="font-mono">{formatCurrency(receipt.fees, receipt.currency)}</span>
              </div>
              {receipt.discount > 0 && (
                <div className="flex justify-between text-[#4ade80]">
                  <span>Discount</span>
                  <span className="font-mono">-{formatCurrency(receipt.discount, receipt.currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-semibold text-white pt-1.5 border-t border-white/10">
                <span>Total Settlement</span>
                <span className="font-mono text-[#d4a84f]">
                  {formatCurrency(receipt.total, receipt.currency)}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3.5 text-xs text-[#9aa5b5] leading-relaxed">
            <span className="text-[#d4a84f] font-medium">Ownership Terms: </span>
            {receipt.termsSummary}
            {receipt.ownershipRef ? ` · Registry Ref: ${receipt.ownershipRef}` : ''}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="be-clay-btn px-5 py-2.5 bg-[#d4a84f] text-[#090b10] font-semibold text-sm"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
