import React, { memo, useCallback, useMemo, useState } from 'react';
import {
  CITIZEN_COOLDOWN_MS,
  CITIZEN_DAY_LIMIT,
  CITIZEN_WINDOW_LIMIT,
  canPerformCitizenAction,
  computeCitizenEconomyModifiers,
  generateCitizenComments,
  getCitizenMilestoneOptions,
  normalizeCitizenState,
  type CitizenActionKind,
  type CitizenTone,
} from '../game/citizenEconomy';
import { computeEconomySnapshot, formatNumber } from '../game/rules';
import type { GameState } from '../game/types';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Coins,
  Globe,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
} from './GameIcons';

interface CitizenEconomyCardProps {
  state: GameState;
  serverOffsetMs: number;
  disabledReason?: string | null;
  busyActionId?: string | null;
  onAction: (kind: CitizenActionKind, targetId: string) => void;
}

const SENTIMENT_TONE: Record<CitizenTone, { badge: string; text: string }> = {
  positive: {
    badge: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
    text: 'Positive',
  },
  mixed: {
    badge: 'bg-sky-500/15 text-sky-700 border-sky-500/30',
    text: 'Balanced',
  },
  concern: {
    badge: 'bg-amber-500/15 text-amber-800 border-amber-500/35',
    text: 'Concerned',
  },
};

export const CitizenEconomyCard: React.FC<CitizenEconomyCardProps> = memo(({
  state,
  serverOffsetMs,
  disabledReason = null,
  busyActionId = null,
  onAction,
}) => {
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [sharingTargetId, setSharingTargetId] = useState<string | null>(null);
  const nowSrv = Math.max(state.t || 0, Date.now() + serverOffsetMs);

  const snap = useMemo(() => computeEconomySnapshot(state, { nowMs: nowSrv }), [state, nowSrv]);
  const citizenState = useMemo(() => normalizeCitizenState(state.citizen, nowSrv), [state.citizen, nowSrv]);
  const mods = useMemo(() => computeCitizenEconomyModifiers(state, nowSrv), [state, nowSrv]);
  const comments = useMemo(
    () => generateCitizenComments(state, snap, nowSrv),
    [state, snap, nowSrv],
  );
  const milestones = useMemo(
    () => getCitizenMilestoneOptions(state, snap, nowSrv),
    [state, snap, nowSrv],
  );

  const windowUsed = citizenState.recentActionMs.length;
  const windowRemaining = Math.max(0, CITIZEN_WINDOW_LIMIT - windowUsed);
  const dayUsed = citizenState.sharesToday;
  const dayRemaining = Math.max(0, CITIZEN_DAY_LIMIT - dayUsed);
  const cooldownLeftMs = Math.max(0, citizenState.lastActionMs + CITIZEN_COOLDOWN_MS - nowSrv);

  const totalB = useMemo(
    () =>
      Object.values(state.b || {}).reduce(
        (acc, val) => acc + Math.max(0, Math.floor(Number(val) || 0)),
        0,
      ),
    [state.b],
  );
  const nextWeight = Math.round((1 / (1 + windowUsed * 0.5)) * 1000) / 1000;
  const previewTip =
    totalB > 0
      ? Math.floor(Math.min(25_000, Math.max(10, Math.max(0, snap.net) * 4) * nextWeight))
      : 0;

  const prodPct = Math.round((mods.productivityMod - 1) * 100);
  const tourismPct = Math.round(mods.tourismInvestmentBonus * 1000) / 10;
  const cooldownSec = Math.ceil(cooldownLeftMs / 1000);
  const isActionGloballyBlocked = Boolean(disabledReason) || windowRemaining <= 0 || dayRemaining <= 0;

  const handleVerifiedShare = useCallback(
    async (milestoneId: string, label: string, metricText: string) => {
      if (sharingTargetId) return;
      const countryName = state.country?.[1] || 'My Nation';
      const shareText = `${countryName} Milestone — ${label}: ${metricText} (GDP ₨ ${formatNumber(snap.realGdp)})`;
      const shareUrl = typeof window !== 'undefined' ? window.location.origin : '';
      setSharingTargetId(milestoneId);
      setShareNotice(null);
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          await navigator.share({
            title: `${countryName} Economic Bulletin`,
            text: shareText,
            ...(shareUrl ? { url: shareUrl } : {}),
          });
          setShareNotice(`Shared "${label}" bulletin.`);
          onAction('share_milestone', milestoneId);
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareUrl ? `${shareText} · ${shareUrl}` : shareText);
          setShareNotice(`Bulletin copied to clipboard for sharing.`);
          onAction('share_milestone', milestoneId);
          return;
        }
        setShareNotice('Sharing requires system share or clipboard permission.');
      } catch (err) {
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'AbortError') {
          setShareNotice('Share cancelled — milestone reward was not claimed.');
        } else {
          setShareNotice('Unable to complete share action. Please allow clipboard or share access.');
        }
      } finally {
        setSharingTargetId(null);
      }
    },
    [sharingTargetId, state.country, snap.realGdp, onAction],
  );

  return (
    <section className="ref-card" aria-label="Citizen Sentiment and National Economy">
      <div className="home-sec-head" style={{ alignItems: 'flex-start', gap: 10 }}>
        <div>
          <span className="home-sec-title-ic">
            <Users size={17} color="#0284c7" />
            <h3>Citizen Pulse &amp; National Sentiment</h3>
          </span>
          <p className="dim" style={{ fontSize: 12, marginTop: 3 }}>
            Citizens react live to prices, inflation, purchasing power, jobs &amp; grid stability. Endorse feedback or share real bulletins for a bounded productivity lift.
          </p>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 3,
            flexShrink: 0,
          }}
        >
          <span
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-bold ${
              prodPct >= 0
                ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700'
                : 'border-rose-500/30 bg-rose-500/15 text-rose-700'
            }`}
          >
            <TrendingUp size={12} />
            {mods.productivityMod.toFixed(2)}× ({prodPct >= 0 ? `+${prodPct}%` : `${prodPct}%`})
          </span>
          <small className="dim" style={{ fontSize: 11 }}>
            Cap 0.90×–1.14×
          </small>
        </div>
      </div>

      {disabledReason && (
        <div
          role="status"
          className="mt-2 flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-900"
        >
          <ShieldAlert size={15} className="shrink-0" />
          <span>{disabledReason}</span>
        </div>
      )}

      {shareNotice && (
        <div
          role="status"
          className="mt-2 flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-900"
        >
          <CheckCircle2 size={14} className="shrink-0 text-sky-600" />
          <span>{shareNotice}</span>
        </div>
      )}

      {/* 3 Core Macro Sentiment Gauges */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-slate-200/70 bg-slate-50/75 px-2.5 py-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
            <span>Confidence</span>
            <Sparkles size={12} color="#2563eb" />
          </div>
          <div className="mt-0.5 text-base font-extrabold text-slate-900">
            {mods.confidencePctDisplay}%
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/70 bg-slate-50/75 px-2.5 py-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
            <span>Engagement</span>
            <MessageSquare size={12} color="#059669" />
          </div>
          <div className="mt-0.5 text-base font-extrabold text-slate-900">
            {mods.publicEngagementPct}%
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/70 bg-slate-50/75 px-2.5 py-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
            <span>Tourism FDI</span>
            <Globe size={12} color="#7c3aed" />
          </div>
          <div className="mt-0.5 text-base font-extrabold text-slate-900">
            {tourismPct >= 0 ? `+${tourismPct}%` : `${tourismPct}%`}
          </div>
        </div>
      </div>

      {/* Rate-limit & anti-spam transparency bar */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/60 bg-white/70 px-2.5 py-1.5 text-[11px] text-slate-600">
        <span>
          10m window: <b>{windowUsed}/{CITIZEN_WINDOW_LIMIT}</b> · Daily: <b>{dayUsed}/{CITIZEN_DAY_LIMIT}</b>
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock size={11} />
          {cooldownSec > 0 ? (
            <b className="text-amber-700">Cooldown {cooldownSec}s</b>
          ) : (
            <span>{Math.round(CITIZEN_COOLDOWN_MS / 1000)}s cooldown · 20m decay</span>
          )}
        </span>
      </div>

      {/* Live Citizen Comments */}
      <div className="mt-3 space-y-2">
        <div className="flex items-center justify-between text-xs font-bold text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <MessageSquare size={13} color="#2563eb" />
            Live Citizen Voices
          </span>
          <span className="dim font-normal">Endorse helpful feedback</span>
        </div>

        {comments.map((c) => {
          const check = canPerformCitizenAction(state, 'endorse_comment', c.id, nowSrv);
          const alreadyDone = c.endorsed;
          const isBusy = busyActionId === `endorse_comment:${c.id}`;
          const tone = SENTIMENT_TONE[c.tone];
          const canClick = check.ok && !disabledReason && !isBusy && !isActionGloballyBlocked;

          return (
            <div
              key={c.id}
              className="rounded-xl border border-slate-200/80 bg-white/85 p-2.5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900">{c.author}</span>
                    <span className="text-[11px] text-slate-500">· {c.district}</span>
                    <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${tone.badge}`}>
                      {tone.text}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-snug text-slate-700">{c.text}</p>
                </div>

                <button
                  type="button"
                  disabled={!canClick}
                  onClick={() => onAction('endorse_comment', c.id)}
                  className={`btn sm shrink-0 ${canClick ? 'mint' : ''}`}
                  title={disabledReason || check.reason || 'Endorse citizen voice'}
                >
                  {alreadyDone ? (
                    <>
                      <CheckCircle2 size={13} />
                      <span>Endorsed</span>
                    </>
                  ) : isBusy ? (
                    <span>Syncing…</span>
                  ) : (
                    <span>Endorse</span>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Verifiable Milestone Bulletins */}
      <div className="mt-3.5 space-y-2">
        <div className="flex items-center justify-between text-xs font-bold text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <Award size={13} color="#d97706" />
            National Milestone Bulletins
          </span>
          <span className="dim font-normal">Single reward per milestone</span>
        </div>

        {milestones.map((m) => {
          const check = m.eligible
            ? canPerformCitizenAction(state, 'share_milestone', m.id, nowSrv)
            : { ok: false, reason: 'Milestone requirements not met yet.' };
          const alreadyShared = m.shared;
          const isBusy = busyActionId === `share_milestone:${m.id}` || sharingTargetId === m.id;
          const canClick = m.eligible && check.ok && !disabledReason && !isBusy && !isActionGloballyBlocked;

          return (
            <div
              key={m.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 px-2.5 py-2"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-900">{m.label}</span>
                  {!m.eligible && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      <AlertTriangle size={10} />
                      Locked
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600">{m.metricText}</p>
              </div>

              <button
                type="button"
                disabled={!canClick}
                onClick={() => void handleVerifiedShare(m.id, m.label, m.metricText)}
                className={`btn sm shrink-0 ${canClick ? 'gold' : ''}`}
                title={disabledReason || check.reason || 'Share national milestone'}
              >
                {alreadyShared ? (
                  <>
                    <CheckCircle2 size={13} />
                    <span>Shared</span>
                  </>
                ) : isBusy ? (
                  <span>Sharing…</span>
                ) : (
                  <>
                    <Coins size={13} />
                    <span>
                      Share ({m.eligible ? (previewTip > 0 ? `+₨ ${formatNumber(previewTip)}` : 'Boost') : 'Locked'})
                    </span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
});
