import React, { memo } from 'react';
import type { PermanentRewardClaimRecord } from '../../game/rewardIdentity';
import type { GameState } from '../../game/types';
import { RewardsDashboard } from '../rewards/RewardsDashboard';

interface QuestsTabProps {
  state: GameState;
  uid?: string | null;
  dayKey: string;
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

export const QuestsTab: React.FC<QuestsTabProps> = memo(({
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
}) => {
  return (
    <RewardsDashboard
      state={state}
      uid={uid}
      dayKey={dayKey}
      weekKey={weekKey}
      rankPosition={rankPosition}
      serverOffsetMs={serverOffsetMs}
      claimingRewardId={claimingRewardId}
      claimedCanonicalKeys={claimedCanonicalKeys}
      permanentClaimHistory={permanentClaimHistory}
      onClaimDailySlot={onClaimDailySlot}
      onClaimDailyQuest={onClaimDailyQuest}
      onClaimWeekly={onClaimWeekly}
      onClaimAchievement={onClaimAchievement}
      onClaimChallenge={onClaimChallenge}
      onClaimMilestone={onClaimMilestone}
    />
  );
}, (prev, next) => {
  if (
    prev.uid !== next.uid ||
    prev.dayKey !== next.dayKey ||
    prev.weekKey !== next.weekKey ||
    prev.rankPosition !== next.rankPosition ||
    prev.serverOffsetMs !== next.serverOffsetMs ||
    prev.claimingRewardId !== next.claimingRewardId ||
    prev.claimedCanonicalKeys !== next.claimedCanonicalKeys ||
    prev.permanentClaimHistory !== next.permanentClaimHistory ||
    prev.onClaimDailySlot !== next.onClaimDailySlot ||
    prev.onClaimDailyQuest !== next.onClaimDailyQuest ||
    prev.onClaimWeekly !== next.onClaimWeekly ||
    prev.onClaimAchievement !== next.onClaimAchievement ||
    prev.onClaimChallenge !== next.onClaimChallenge ||
    prev.onClaimMilestone !== next.onClaimMilestone
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  return (
    p.dSlot === n.dSlot &&
    p.dLastDay === n.dLastDay &&
    p.dHist === n.dHist &&
    p.questDay === n.questDay &&
    p.questIds === n.questIds &&
    p.qHist === n.qHist &&
    p.weeklyDay === n.weeklyDay &&
    p.weeklyClaimed === n.weeklyClaimed &&
    p.achievements === n.achievements &&
    p.challenges === n.challenges &&
    p.milestones === n.milestones &&
    p.cash === n.cash &&
    p.gems === n.gems &&
    p.streak === n.streak &&
    p.fused === n.fused &&
    p.rank === n.rank &&
    p.gov === n.gov &&
    Math.floor(p.hap) === Math.floor(n.hap) &&
    Math.floor(p.appr) === Math.floor(n.appr) &&
    Math.floor(p.pop) === Math.floor(n.pop) &&
    (p.boost > 0) === (n.boost > 0) &&
    p.tax === n.tax &&
    p.wel === n.wel &&
    p.edu === n.edu &&
    p.fuel === n.fuel &&
    p.carbon === n.carbon &&
    p.luxury === n.luxury &&
    p.corp === n.corp &&
    p.gst === n.gst &&
    p.prop === n.prop &&
    p.duty === n.duty &&
    p.tourism === n.tourism &&
    p.digital === n.digital &&
    p.wealth === n.wealth &&
    p.rd === n.rd &&
    p.green === n.green &&
    p.transitSub === n.transitSub &&
    p.b === n.b &&
    p.bPolicies === n.bPolicies &&
    p.pol === n.pol &&
    p.stk === n.stk &&
    p.tech === n.tech &&
    p.techLvls === n.techLvls &&
    p.upgHist === n.upgHist &&
    p.megaProjects === n.megaProjects &&
    p.diplomacy === n.diplomacy &&
    p.resources === n.resources &&
    p.finance === n.finance &&
    p.gx?.lvl === n.gx?.lvl &&
    p.gx?.blk === n.gx?.blk &&
    p.gx?.pb === n.gx?.pb &&
    p.activeFx === n.activeFx &&
    p.sub === n.sub
  );
});
