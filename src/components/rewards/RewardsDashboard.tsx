import React, { memo, useEffect, useMemo, useState } from 'react';
import rewardsChestImg from '../../assets/images/rewards_treasure_3d_1795980595202.jpg';
import { ACHIEVEMENTS, CHALLENGES_ALL, WEEKLY_MISSIONS } from '../../game/constants';
import {
  DAILY_QUEST_POOL,
  formatCountdownShort,
  getDailyQuestsView,
  getDailyRewardsView,
  msUntilNextKarachiDay,
  rewardsDayKey,
} from '../../game/rewards';
import {
  formatNumber,
  MILESTONES,
  selectWeeklyMissionIds,
} from '../../game/rules';
import {
  isStandardRewardPermanentlyClaimed,
  type PermanentRewardClaimRecord,
} from '../../game/rewardIdentity';
import type { GameState } from '../../game/types';
import {
  Award,
  Calendar,
  CashCoinIcon,
  CheckCircle2,
  Compass,
  Crown,
  GemDiamondIcon,
  Gift,
  Landmark,
  Sparkles,
  Sun,
  Trophy,
  Zap,
} from '../GameIcons';

const DailyResetCountdown = memo(function DailyResetCountdown({
  serverOffsetMs = 0,
}: {
  serverOffsetMs?: number;
}) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => (t + 1) % 1_000_000), 1000);
    return () => window.clearInterval(id);
  }, []);

  void tick;
  const nowMs = Date.now() + serverOffsetMs;
  const msLeft = msUntilNextKarachiDay(nowMs);
  return (
    <span className="rw-timer">
      <Calendar size={12} />
      <span>Resets in {formatCountdownShort(msLeft)}</span>
    </span>
  );
});

export interface RewardsDashboardProps {
  state: GameState;
  uid?: string | null;
  dayKey?: string;
  weekKey: string;
  rankPosition: number;
  serverOffsetMs?: number;
  claimingRewardId?: string | null;
  claimedCanonicalKeys?: readonly string[];
  permanentClaimHistory?: readonly PermanentRewardClaimRecord[];
  onClaimDailySlot?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onClaimDailyQuest?: (questId: string, e: React.MouseEvent<HTMLButtonElement>) => void;
  onClaimWeekly?: (missionId: string, e: React.MouseEvent<HTMLButtonElement>) => void;
  onClaimAchievement?: (achievementId: string, e: React.MouseEvent<HTMLButtonElement>) => void;
  onClaimChallenge?: (challengeId: string, e: React.MouseEvent<HTMLButtonElement>) => void;
  onClaimMilestone: (milestoneId: string, e: React.MouseEvent<HTMLButtonElement>) => void;
}

export const RewardsDashboard = memo(function RewardsDashboard({
  state,
  uid,
  dayKey,
  weekKey,
  rankPosition,
  serverOffsetMs = 0,
  claimingRewardId = null,
  claimedCanonicalKeys,
  permanentClaimHistory,
  onClaimDailySlot,
  onClaimDailyQuest,
  onClaimWeekly,
  onClaimAchievement,
  onClaimChallenge,
  onClaimMilestone,
}: RewardsDashboardProps) {
  const [achTierFilter, setAchTierFilter] = useState<'all' | 'Bronze' | 'Silver' | 'Gold' | 'Diamond'>('all');
  const [showAllWeekly, setShowAllWeekly] = useState(false);
  const [historySourceFilter, setHistorySourceFilter] = useState<'all' | 'rewards' | 'events' | 'ads'>('all');

  const [minuteTick, setMinuteTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setMinuteTick((v) => v + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
  void minuteTick;

  const rawNowMs = Date.now() + serverOffsetMs;
  const activeDayKey = dayKey || rewardsDayKey(rawNowMs);
  const minuteBucketNowMs = Math.floor(rawNowMs / 30_000) * 30_000;
  const dailyView = useMemo(() => {
    return getDailyRewardsView(state, minuteBucketNowMs);
  }, [state, minuteBucketNowMs]);

  const dailyQuestsView = useMemo(
    () => getDailyQuestsView(state, activeDayKey, rankPosition),
    [state, activeDayKey, rankPosition],
  );

  const claimedCanonicalSet = useMemo(
    () => new Set(claimedCanonicalKeys || []),
    [claimedCanonicalKeys],
  );

  const weeklyIndices = useMemo(() => selectWeeklyMissionIds(weekKey), [weekKey]);
  const weeklyActiveSet = useMemo(() => new Set(weeklyIndices), [weeklyIndices]);
  const weeklyClaimed = state.weeklyDay === weekKey ? state.weeklyClaimed || {} : {};
  const availableAchievements = useMemo(
    () =>
      ACHIEVEMENTS.filter(
        (a) => !isStandardRewardPermanentlyClaimed('achievement', a.id, claimedCanonicalSet, state),
      ),
    [claimedCanonicalSet, state],
  );
  const unlockedAchCount = ACHIEVEMENTS.length - availableAchievements.length;
  const filteredAchievements = useMemo(
    () =>
      achTierFilter === 'all'
        ? availableAchievements
        : availableAchievements.filter((a) => a.tier === achTierFilter),
    [achTierFilter, availableAchievements],
  );
  const availableChallenges = useMemo(
    () =>
      CHALLENGES_ALL.filter(
        (c) => !isStandardRewardPermanentlyClaimed('challenge', c.id, claimedCanonicalSet, state),
      ),
    [claimedCanonicalSet, state],
  );
  const completedChalCount = CHALLENGES_ALL.length - availableChallenges.length;
  const availableMilestones = useMemo(
    () =>
      MILESTONES.filter(
        (m) => !isStandardRewardPermanentlyClaimed('milestone', m.id, claimedCanonicalSet, state),
      ),
    [claimedCanonicalSet, state],
  );
  const completedMilestoneCount = MILESTONES.length - availableMilestones.length;

  const filteredClaimHistory = useMemo(() => {
    const list = permanentClaimHistory || [];
    if (historySourceFilter === 'all') return list;
    if (historySourceFilter === 'rewards') {
      return list.filter((r) => r.source === 'rewards' || r.source === 'legacy_save');
    }
    return list.filter((r) => r.source === historySourceFilter);
  }, [permanentClaimHistory, historySourceFilter]);

  const dailyAvailCount = dailyView.slots.filter((s) => s.status === 'available').length;
  const dailyQuestsReady = dailyQuestsView.quests.filter((q) => q.ready && !q.claimed).length;
  const activeSlot = dailyView.slots.find((s) => s.day === dailyView.activeSlotDay) || dailyView.slots[0];

  return (
    <div className="rw-dash" data-testid="rewards-dashboard">
      <div className="rw-hero-showcase">
        <div className="rw-hero-thumb">
          <img src={rewardsChestImg} alt="3D treasure vault" />
        </div>
        <div className="rw-hero-copy">
          <h3>National Rewards Vault</h3>
          <p>
            Complete daily national objectives, rotating quests, and strategic milestones. Separate from
            promotional ads.
          </p>
          <div className="rw-hero-metrics" aria-label="Rewards progress summary">
            <span>{dailyQuestsView.claimedCount}/5 Quests</span>
            <span>{unlockedAchCount}/{ACHIEVEMENTS.length} Achievements</span>
            <span>{completedChalCount}/{CHALLENGES_ALL.length} Challenges</span>
          </div>
        </div>
        <div className={`rw-hero-badge${dailyAvailCount + dailyQuestsReady > 0 ? ' is-ready' : ''}`}>
          {dailyAvailCount + dailyQuestsReady > 0
            ? `${dailyAvailCount + dailyQuestsReady} Ready to Claim`
            : `Cycle Day ${dailyView.slots.filter((s) => s.status === 'claimed').length}/5`}
        </div>
      </div>

      {/* SECTION 1: DAILY REWARDS (5-DAY CHALLENGE CYCLE) */}
      <section className="rw-section rw-daily-sec" aria-label="Daily Rewards" data-testid="daily-rewards-section">
        <div className="rw-sec-hdr">
          <div className="rw-sec-title-group">
            <h3>
              <Gift size={18} color="var(--mint)" />
              <span>Daily Rewards &middot; 5-Day Challenge Cycle</span>
            </h3>
            <p className="rw-sec-sub">
              Each vault tier requires an active national objective — no passive login handouts. Resets daily at
              00:00 Asia/Karachi.
            </p>
          </div>
          <DailyResetCountdown serverOffsetMs={serverOffsetMs} />
        </div>

        <div className={`rw-active-banner ${dailyView.claimedToday ? 'is-done' : dailyView.activeSlotMet ? 'is-ready' : 'is-progress'}`}>
          <div className="rw-active-banner-copy">
            <span className="rw-active-kicker">
              {dailyView.claimedToday
                ? `Today's Vault Claimed (Day ${dailyView.activeSlotDay})`
                : dailyView.activeSlotMet
                  ? `Day ${activeSlot.day} Objective Complete — Ready`
                  : `Today's Objective · Day ${activeSlot.day}: ${activeSlot.title}`}
            </span>
            <p>
              {dailyView.claimedToday
                ? 'Return after midnight Asia/Karachi to unlock the next challenge tier.'
                : activeSlot.reqDetail}
            </p>
          </div>
          {!dailyView.claimedToday && (
            <div className="rw-active-banner-stat">
              <b>
                {activeSlot.progress} / {activeSlot.goal}
              </b>
              {dailyView.activeSlotMet && (
                <button
                  type="button"
                  className="btn sm mint btn-glow rw-claim-btn"
                  disabled={!onClaimDailySlot || claimingRewardId === 'daily_slot'}
                  onClick={(e) => onClaimDailySlot?.(e)}
                >
                  {claimingRewardId === 'daily_slot' ? 'Claiming…' : `Claim Day ${activeSlot.day}`}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="rw-daily-grid">
          {dailyView.slots.map((slot) => {
            const isAvail = slot.status === 'available';
            const isInProg = slot.status === 'in_progress';
            const isClaimed = slot.status === 'claimed';
            const pct = Math.min(100, Math.round((slot.progress / Math.max(1, slot.goal)) * 100));

            return (
              <article key={slot.day} className={`rw-slot ${slot.status}`} data-testid={`daily-slot-${slot.day}`}>
                <div className="rw-slot-top">
                  <span className="rw-slot-day">Day {slot.day}</span>
                  <span className={`rw-slot-state ${slot.status}`}>
                    {isClaimed ? 'Claimed' : isAvail ? 'Ready' : isInProg ? 'Active' : 'Locked'}
                  </span>
                </div>

                <div className="rw-slot-head">
                  <span className={`rw-slot-ic${isAvail ? ' li-reward-ready' : ''}`} aria-hidden="true">
                    {slot.day === 1 ? (
                      <Sun size={22} color="#f59e0b" />
                    ) : slot.day === 2 ? (
                      <CashCoinIcon size={22} />
                    ) : slot.day === 3 ? (
                      <Landmark size={21} color="#2563eb" />
                    ) : slot.day === 4 ? (
                      <Zap size={21} color="#7c3aed" />
                    ) : (
                      <Crown size={22} color="#d97706" />
                    )}
                  </span>
                  <div className="rw-slot-titles">
                    <b>{slot.title}</b>
                    <small>{slot.reqTitle}</small>
                  </div>
                </div>

                <div className="rw-slot-req-box">
                  <div className="rw-slot-req-meta">
                    <span>Objective</span>
                    <b>
                      {slot.progress}/{slot.goal}
                    </b>
                  </div>
                  <div className="rw-slot-track" aria-label={`Day ${slot.day} objective progress`}>
                    <i style={{ width: `${pct}%` }} />
                  </div>
                </div>

                <div className="rw-slot-rewards">
                  <span className="rw-reward-cash">
                    <CashCoinIcon size={13} />
                    <span>+₨ {formatNumber(slot.coins)}</span>
                  </span>
                  <span className="rw-reward-gems">
                    <GemDiamondIcon size={13} />
                    <span>+{slot.diamonds} Diamonds</span>
                  </span>
                  {slot.bonusLabel && <span className="rw-reward-bonus">{slot.bonusLabel}</span>}
                </div>

                <div className="rw-slot-foot">
                  {isClaimed ? (
                    <span className="rw-claimed-tag">
                      <CheckCircle2 size={14} />
                      <span>Completed</span>
                    </span>
                  ) : isAvail ? (
                    <button
                      type="button"
                      className="btn sm mint btn-glow rw-claim-btn"
                      disabled={!onClaimDailySlot || claimingRewardId === 'daily_slot'}
                      onClick={(e) => onClaimDailySlot?.(e)}
                    >
                      {claimingRewardId === 'daily_slot' ? 'Claiming…' : `Claim Day ${slot.day}`}
                    </button>
                  ) : isInProg ? (
                    <span className="rw-progress-tag">Progress {pct}%</span>
                  ) : (
                    <span className="rw-locked-tag">Complete Day {slot.day - 1}</span>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {dailyView.history.length > 0 && (
          <div className="rw-hist">
            <span className="rw-hist-title">Recent Daily Vault Claims</span>
            {dailyView.history.slice(0, 4).map((h, i) => (
              <div key={`${h.day}-${h.label}-${i}`} className="rw-hist-row">
                <span>
                  <b>{h.label}</b> &middot; {h.day}
                </span>
                <span className="rw-hist-val">
                  +₨ {formatNumber(h.coins)} &middot; +{h.diamonds} Diamonds{h.bonus ? ` · ${h.bonus}` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 2: DAILY QUESTS */}
      <section className="rw-section" aria-label="Daily Quests" data-testid="daily-quests-section">
        <div className="tradelim" style={{ marginTop: 4 }}>
          <span>
            <Compass size={14} color="var(--mint)" /> Daily Quests (5 of {DAILY_QUEST_POOL.length} Daily Pool)
          </span>
          <b>
            {dailyQuestsView.claimedCount}/5 Claimed · {activeDayKey}
          </b>
        </div>

        <div className="list" data-testid="daily-quests-list">
          {dailyQuestsView.quests.map(({ def, progress, goal, ready, claimed }) => {
            const pct = Math.max(0, Math.min(100, (progress / Math.max(1, goal)) * 100));
            return (
              <div
                key={def.id}
                className="row"
                data-testid={`daily-quest-${def.id}`}
                style={{ '--c': claimed ? 'var(--mint)' : ready ? 'var(--gold)' : 'var(--cy)' } as React.CSSProperties}
              >
                <div className={`em${ready && !claimed ? ' li-reward-ready' : ''}`}>
                  {claimed ? <CheckCircle2 size={22} color="var(--mint)" /> : <Compass size={22} color="var(--cy)" />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h2>
                    <span>{def.t}</span>
                    <span className="lv" style={{ textTransform: 'capitalize' }}>
                      {def.cat}
                    </span>
                  </h2>
                  <p>
                    {formatNumber(Math.min(progress, goal))} / {formatNumber(goal)}
                  </p>
                  <div className="bmeta">
                    <span style={{ color: 'var(--gold)' }}>
                      +₨ {formatNumber(def.coins)} <CashCoinIcon size={11} />
                    </span>
                    <span style={{ color: 'var(--cy)' }}>
                      +{def.r} <GemDiamondIcon size={11} />
                    </span>
                  </div>
                  <div className="bar" style={{ marginTop: 5 }}>
                    <i style={{ width: `${pct}%`, '--c': claimed ? 'var(--mint)' : 'var(--cy)' } as React.CSSProperties} />
                  </div>
                </div>
                {claimed ? (
                  <span className="lv" style={{ background: 'var(--mint-soft)', color: 'var(--mint-ink)' }}>
                    Claimed
                  </span>
                ) : (
                  <button
                    type="button"
                    className={`btn sm ${ready ? 'mint btn-glow' : 'no'}`}
                    disabled={!ready || !onClaimDailyQuest || claimingRewardId === `dq_${def.id}`}
                    onClick={(e) => onClaimDailyQuest?.(def.id, e)}
                  >
                    {claimingRewardId === `dq_${def.id}` ? (
                      'Claiming…'
                    ) : ready ? (
                      <>
                        <span>Claim +{def.r}</span>
                        <GemDiamondIcon size={12} />
                      </>
                    ) : (
                      `${Math.floor(pct)}%`
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 3: WEEKLY STRATEGIC MISSIONS, ACHIEVEMENTS, CHALLENGES & MILESTONES */}
      <section className="rw-section" aria-label="Missions and Milestones">
        <div className="tradelim" style={{ marginTop: 4 }}>
          <span>
            <Sparkles size={14} color="var(--cy)" /> Weekly Strategic Missions ({WEEKLY_MISSIONS.length} Pool)
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <b>{weekKey}</b>
            <button
              type="button"
              className="btn sm"
              style={{ padding: '4px 10px', fontSize: 11, minHeight: 28 }}
              onClick={() => setShowAllWeekly((v) => !v)}
            >
              {showAllWeekly ? 'Active 3' : `All ${WEEKLY_MISSIONS.length}`}
            </button>
          </div>
        </div>

        <div className="list">
          {(showAllWeekly ? WEEKLY_MISSIONS : weeklyIndices.map((idx) => WEEKLY_MISSIONS[idx] || WEEKLY_MISSIONS[0])).map((w, listIdx) => {
            const poolIdx = WEEKLY_MISSIONS.findIndex((m) => m.id === w.id);
            const isActiveThisWeek = weeklyActiveSet.has(poolIdx);
            const cur = w.f(state, { rank: rankPosition });
            const pct = Math.max(0, Math.min(100, (cur / w.g) * 100));
            const isClaimed = !!weeklyClaimed[w.id];
            const isReady = isActiveThisWeek && !isClaimed && cur >= w.g;

            return (
              <div
                key={`${w.id}-${listIdx}`}
                className="row"
                style={{ '--c': isClaimed ? 'var(--mint)' : isActiveThisWeek ? 'var(--cy)' : 'var(--mu)' } as React.CSSProperties}
              >
                <div className={`em${isReady ? ' li-reward-ready' : ''}`}>
                  {isClaimed ? <CheckCircle2 size={22} color="var(--mint)" /> : <Sparkles size={22} color="var(--cy)" />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h2>
                    <span>{w.t}</span>
                    <span className="lv">
                      +{w.r} <GemDiamondIcon size={12} />
                    </span>
                    {showAllWeekly && !isActiveThisWeek && (
                      <span className="lv" style={{ borderColor: 'var(--border-subtle)', color: 'var(--mu)' }}>
                        Next Rotation
                      </span>
                    )}
                  </h2>
                  <p>
                    {Math.min(Math.floor(cur), w.g).toLocaleString('en-US')} / {w.g.toLocaleString('en-US')}
                  </p>
                  <div className="bar" style={{ marginTop: 6 }}>
                    <i style={{ width: `${pct}%`, '--c': isClaimed ? 'var(--mint)' : 'var(--cy)' } as React.CSSProperties} />
                  </div>
                </div>
                {isClaimed ? (
                  <span className="lv" style={{ background: 'var(--mint-soft)', color: 'var(--mint-ink)' }}>
                    Claimed
                  </span>
                ) : !isActiveThisWeek ? (
                  <span className="dim" style={{ fontSize: 11, fontWeight: 700 }}>
                    Standby
                  </span>
                ) : (
                  <button
                    type="button"
                    className={`btn sm ${isReady ? 'gold btn-glow' : 'no'}`}
                    disabled={!isReady || !onClaimWeekly || claimingRewardId === `wk_${w.id}`}
                    onClick={(e) => onClaimWeekly?.(w.id, e)}
                  >
                    {claimingRewardId === `wk_${w.id}` ? (
                      'Claiming…'
                    ) : isReady ? (
                      <>
                        <span>Claim +{w.r}</span>
                        <GemDiamondIcon size={13} />
                      </>
                    ) : (
                      `${Math.floor(pct)}%`
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="gxh" style={{ marginTop: 6, justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Award size={15} color="var(--gold)" />
            <span>
              Available Achievements ({availableAchievements.length} remaining · {unlockedAchCount}/{ACHIEVEMENTS.length} Claimed)
            </span>
          </span>
          <div className="chiprow" style={{ gap: 6 }}>
            {(['all', 'Bronze', 'Silver', 'Gold', 'Diamond'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                className={achTierFilter === tier ? 'on' : ''}
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={() => setAchTierFilter(tier)}
              >
                {tier === 'all' ? `Available (${availableAchievements.length})` : tier}
              </button>
            ))}
          </div>
        </div>

        <div className="list g2" data-testid="achievements-grid">
          {filteredAchievements.length === 0 ? (
            <div className="rw-hist" style={{ gridColumn: '1 / -1' }}>
              <span className="rw-hist-title">
                All {achTierFilter === 'all' ? 'National' : achTierFilter} Achievements completed and permanently locked in Claim History below.
              </span>
            </div>
          ) : (
            filteredAchievements.map((a) => {
              const cur = a.f(state);
              const pct = Math.max(0, Math.min(100, (cur / a.goal) * 100));
              const isReady = cur >= a.goal;
              const isBusy = claimingRewardId === `ach_${a.id}`;
              const tierClass = `ach-tier-${a.tier.toLowerCase()}`;

              return (
                <div
                  key={a.id}
                  className="row"
                  data-testid={`achievement-${a.id}`}
                  style={{ '--c': a.tier === 'Diamond' ? 'var(--cy)' : a.tier === 'Gold' ? 'var(--gold)' : 'var(--vio)' } as React.CSSProperties}
                >
                  <div className={`em${isReady ? ' li-reward-ready' : ''}`}>
                    <Award size={22} color="var(--gold)" />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h2>
                      <span>{a.n}</span>
                      <span className={`lv ${tierClass}`}>{a.tier}</span>
                    </h2>
                    <p>
                      {a.desc} ({formatNumber(Math.min(Math.floor(cur), a.goal))} / {formatNumber(a.goal)})
                    </p>
                    <div className="bmeta">
                      <span style={{ color: 'var(--cy)' }}>
                        +{a.rewardGems} <GemDiamondIcon size={11} />
                      </span>
                      <span style={{ color: 'var(--gold)' }}>
                        +₨ {formatNumber(a.rewardCash)} <CashCoinIcon size={11} />
                      </span>
                    </div>
                    <div className="bar" style={{ marginTop: 5 }}>
                      <i style={{ width: `${pct}%`, '--c': 'var(--gold)' } as React.CSSProperties} />
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn sm ${isReady ? 'gold btn-glow' : 'no'}`}
                    disabled={!isReady || !onClaimAchievement || isBusy}
                    onClick={(e) => onClaimAchievement?.(a.id, e)}
                  >
                    {isBusy ? 'Claiming…' : isReady ? 'Claim' : `${Math.floor(pct)}%`}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="gxh" style={{ marginTop: 6 }}>
          <Trophy size={15} color="var(--cy)" />
          <span>
            Long-Term National Challenges ({availableChallenges.length} remaining · {completedChalCount}/{CHALLENGES_ALL.length} Claimed)
          </span>
        </div>

        <div className="list g2" data-testid="challenges-grid">
          {availableChallenges.length === 0 ? (
            <div className="rw-hist" style={{ gridColumn: '1 / -1' }}>
              <span className="rw-hist-title">
                All Long-Term National Challenges completed and permanently locked in Claim History below.
              </span>
            </div>
          ) : (
            availableChallenges.map((c) => {
              const cur = c.f(state);
              const pct = Math.max(0, Math.min(100, (cur / Math.max(1, c.goal)) * 100));
              const isReady = cur >= c.goal;
              const isBusy = claimingRewardId === `chal_${c.id}`;
              const tierColor = c.tier === 'Grand' ? 'var(--gold)' : c.tier === 'Elite' ? 'var(--vio)' : 'var(--cy)';

              return (
                <div
                  key={c.id}
                  className="row"
                  data-testid={`challenge-${c.id}`}
                  style={{ '--c': tierColor } as React.CSSProperties}
                >
                  <div className={`em${isReady ? ' li-reward-ready' : ''}`}>
                    <Trophy size={22} color={tierColor} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h2>
                      <span>{c.name}</span>
                      <span className="lv" style={{ color: tierColor }}>{c.tier}</span>
                    </h2>
                    <p>
                      {c.desc} ({formatNumber(Math.min(Math.floor(cur), c.goal))} / {formatNumber(c.goal)})
                    </p>
                    <div className="bmeta">
                      <span style={{ color: 'var(--gold)' }}>
                        +₨ {formatNumber(c.rewardCoins)} <CashCoinIcon size={11} />
                      </span>
                      <span style={{ color: 'var(--cy)' }}>
                        +{c.rewardGems} <GemDiamondIcon size={11} />
                      </span>
                    </div>
                    <div className="bar" style={{ marginTop: 5 }}>
                      <i style={{ width: `${pct}%`, '--c': tierColor } as React.CSSProperties} />
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn sm ${isReady ? 'gold btn-glow' : 'no'}`}
                    disabled={!isReady || !onClaimChallenge || isBusy}
                    onClick={(e) => onClaimChallenge?.(c.id, e)}
                  >
                    {isBusy ? 'Claiming…' : isReady ? 'Claim' : `${Math.floor(pct)}%`}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="gxh" style={{ marginTop: 6 }}>
          <Trophy size={15} color="var(--gold)" />
          <span>
            National Milestones ({availableMilestones.length} remaining · {completedMilestoneCount}/{MILESTONES.length} Claimed)
          </span>
        </div>

        <div className="list" data-testid="milestones-grid">
          {availableMilestones.length === 0 ? (
            <div className="rw-hist">
              <span className="rw-hist-title">
                All National Milestones completed and permanently locked in Claim History below.
              </span>
            </div>
          ) : (
            availableMilestones.map((m) => {
              const cur = m.f(state, { rank: rankPosition });
              const pct = Math.max(0, Math.min(100, (cur / m.g) * 100));
              const isReady = cur >= m.g;
              const isBusy = claimingRewardId === `ms_${m.id}`;

              return (
                <div key={m.id} className="row" data-testid={`milestone-${m.id}`} style={{ '--c': 'var(--vio)' } as React.CSSProperties}>
                  <div className={`em${isReady ? ' li-reward-ready' : ''}`}>
                    <Trophy size={22} color="var(--vio)" />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h2>
                      <span>{m.t}</span>
                      <span className="lv">
                        +{m.r} <GemDiamondIcon size={12} />
                      </span>
                    </h2>
                    <p>
                      {Math.min(Math.floor(cur), m.g).toLocaleString('en-US')} / {m.g.toLocaleString('en-US')}
                    </p>
                    <div className="bar" style={{ marginTop: 6 }}>
                      <i style={{ width: `${pct}%`, '--c': 'var(--vio)' } as React.CSSProperties} />
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn sm ${isReady ? 'gold btn-glow' : 'no'}`}
                    disabled={!isReady || isBusy}
                    onClick={(e) => onClaimMilestone(m.id, e)}
                  >
                    {isBusy ? (
                      'Claiming…'
                    ) : isReady ? (
                      <>
                        <span>Claim +{m.r}</span>
                        <GemDiamondIcon size={13} />
                      </>
                    ) : (
                      `${Math.floor(pct)}%`
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* SECTION 4: PERMANENT CLAIM HISTORY */}
      <section className="rw-section" aria-label="Permanent Claim History" data-testid="permanent-claim-history">
        <div className="rw-sec-hdr">
          <div className="rw-sec-title-group">
            <h3>
              <CheckCircle2 size={18} color="var(--mint)" />
              <span>Permanent Claim History ({filteredClaimHistory.length})</span>
            </h3>
            <p className="rw-sec-sub">
              One-time rewards are permanently recorded here and removed from available rewards across devices.
              {uid ? ` · Player: ${uid.slice(0, 10)}` : ''}
            </p>
          </div>
          <div className="chiprow" style={{ gap: 6 }}>
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'rewards', label: 'Rewards' },
                { id: 'events', label: 'Events' },
                { id: 'ads', label: 'Ads' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={historySourceFilter === f.id ? 'on' : ''}
                style={{ fontSize: 11, padding: '4px 9px' }}
                onClick={() => setHistorySourceFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredClaimHistory.length === 0 ? (
          <div className="rw-hist">
            <span className="rw-hist-title">No recorded claims in this category yet.</span>
          </div>
        ) : (
          <div className="rw-hist">
            {filteredClaimHistory.slice(0, 40).map((rec) => (
              <div key={`${rec.canonicalRewardKey}-${rec.txId}`} className="rw-hist-row">
                <div style={{ minWidth: 0 }}>
                  <div>
                    <b>{rec.rewardSummary}</b>{' '}
                    <span className="lv" style={{ marginLeft: 4 }}>
                      {rec.category.replace(/_/g, ' ')}
                    </span>
                    <span className="lv" style={{ marginLeft: 4 }}>
                      {rec.repeatable ? `Cycle${rec.periodKey ? `: ${rec.periodKey}` : ''}` : 'Permanent'}
                    </span>
                  </div>
                  <div className="dim" style={{ fontSize: 11, marginTop: 2 }}>
                    ID: {rec.rewardId}
                    {rec.eventId ? ` · Event: ${rec.eventId}` : ''}
                    {` · ${rec.rewardType} (${formatNumber(rec.rewardQuantity)})`}
                    {` · ${rec.claimedAtMs > 0 ? new Date(rec.claimedAtMs).toUTCString() : 'Legacy Record'}`}
                    {` · Tx: ${rec.txId}`}
                  </div>
                </div>
                <span className="rw-hist-val">
                  {rec.gemsAdded > 0 ? `+${rec.gemsAdded} Diamonds ` : ''}
                  {rec.cashAdded > 0 ? `+₨ ${formatNumber(rec.cashAdded)} ` : ''}
                  {rec.buddyCoinsAdded > 0 ? `+${rec.buddyCoinsAdded} BC ` : ''}
                  {rec.subscriptionGranted ? `${rec.subscriptionGranted}` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
});
