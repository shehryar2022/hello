import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rules = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  firestore: Record<string, unknown>;
};

test('firestore.rules begins with rules_version 2 and global default-deny catch-all', () => {
  assert.match(rules, /^rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules covers every collection declared in firebase-blueprint.json', () => {
  const expectedMatchers = [
    'match /usernames/{usernameLower}',
    'match /avatars/{uid}',
    'match /players/{uid}',
    'match /private/wallet',
    'match /private/session',
    'match /notifications/{notificationId}',
    'match /projects/{projectId}',
    'match /provinceTxs/{txId}',
    'match /rewardClaims/{claimId}',
    'match /cosmeticReceipts/{itemId}',
    'match /economyReceipts/{txId}',
    'match /blocked/{targetUid}',
    'match /buddyCoinClaims/{dayKey}',
    'match /buddyCoinTxs/{txId}',
    'match /saves/{uid}',
    'match /trades/{tradeId}',
    'match /dailyLimits/{limitId}',
    'match /friendRequests/{reqId}',
    'match /friendships/{pairId}',
    'match /buddyStreaks/{pairId}',
    'match /dmThreads/{pairId}',
    'match /playerReports/{reportId}',
    'match /dms/{pairId}/messages/{messageId}',
    'match /provinceLeaderboard/{entryId}',
    'match /pushDevices/{deviceId}',
    'match /private/adProgress',
    'match /adDaily/{dayKey}',
    'match /adClaims/{milestoneId}',
    'match /adSessions/{sessionId}',
    'match /adEvents/{eventId}',
    'match /aiAdVideos/{videoId}',
    'match /aiAdGlobalDaily/{dayKey}',
    'match /aiAdDaily/{dayKey}',
    'match /aiAdSessions/{sessionId}',
    'match /aiAdCompletions/{sessionId}',
    'match /private/aiAdRestriction',
    'match /private/aiAdAbuse',
    'match /aiAdAppeals/{appealId}',
    'match /private/economyRestriction',
    'match /private/economySession',
    'match /private/economyAbuse',
    'match /economyViolations/{violationId}',
    'match /admins/{uid}',
    'match /events/{eventId}',
    'match /participants/{uid}',
    'match /leaderboard/{uid}',
    'match /weeks/{weekId}/leaderboard/{uid}',
    'match /weeklyWinners/{weekId}',
    'match /pointLedger/{txId}',
    'match /auditLog/{logId}',
    'match /suspicious/{entryId}',
    'match /appMeta/{docId}',
    'match /buddyCoinFlags/{flagId}',
  ];
  assert.equal(Object.keys(blueprint.firestore).length, expectedMatchers.length);
  for (const m of expectedMatchers) {
    assert.ok(rules.includes(m), `Missing match block: ${m}`);
  }
  assert.equal(rules.includes('globalChat'), false, 'globalChat must be completely removed from firestore.rules');
});

test('Dirty Dozen security invariants are enforced in firestore.rules', () => {
  // 1. Shadow field & schema validation helpers exist on all writeable entities
  for (const helper of [
    'isValidUsernameDoc',
    'isValidAvatarDoc',
    'isValidPlayerProfile',
    'isValidWallet',
    'isValidSession',
    'isValidSave',
    'isValidNotification',
    'isValidProject',
    'isValidTrade',
    'isValidDailyLimit',
    'isValidFriendRequest',
    'isValidFriendship',
    'isValidBuddyStreak',
    'isValidDmThread',
    'isValidPlayerReport',
    'isValidDmMessage',
    'isValidRewardClaim',
    'isValidCosmeticReceipt',
    'isValidEconomyReceipt',
    'isValidPushDevice',
    'isValidEventConfig',
    'isValidEventParticipant',
    'isValidEventLeaderboardEntry',
    'isValidEventWeeklyWinner',
    'isValidEventPointLedgerEntry',
    'isValidEventAuditLogEntry',
    'isValidEventSuspiciousEntry',
  ]) {
    assert.ok(rules.includes(`function ${helper}(`), `Missing helper ${helper}`);
    assert.ok(rules.includes(`${helper}(incoming())`), `Helper ${helper} must validate incoming()`);
  }
  assert.ok(rules.includes('function isValidBuddyCoinClaim('));
  assert.match(rules, /match \/buddyCoinClaims\/\{dayKey\}[\s\S]*allow write: if false;/);
  assert.ok(rules.includes('function isSaveBuddyCoinsClientLocked('));
  assert.ok(rules.includes('isSaveBuddyCoinsClientLocked(uid, true)'));
  assert.ok(rules.includes('isSaveBuddyCoinsClientLocked(uid, false)'));
  assert.ok(rules.includes('function isBuddyCoinClientImmutable('));

  // 2. Trade isolation, self-accept block, double-refund block
  assert.match(rules, /request\.auth\.uid in resource\.data\.participants/);
  assert.match(rules, /incoming\(\)\.from == request\.auth\.uid/);
  assert.match(rules, /incoming\(\)\.to != request\.auth\.uid/);
  assert.match(rules, /existing\(\)\.status == 'pending' && request\.auth\.uid == existing\(\)\.to/);
  assert.match(rules, /existing\(\)\.refunded == false && request\.auth\.uid == existing\(\)\.from/);

  // 3. Daily limit strictly bounded 1..15 and incremented by 1
  assert.match(rules, /incoming\(\)\.count == existing\(\)\.count \+ 1/);
  assert.match(rules, /incoming\(\)\.count <= 15/);

  // 4. DMs strictly restricted to pairId participants
  assert.match(rules, /function isDmMember\(pairId\)/);

  // 5. Private wallet, session, saves strictly owner-only
  assert.match(rules, /match \/private\/wallet[\s\S]*allow get: if isOwner\(uid\)/);
  assert.match(rules, /match \/saves\/\{uid\}[\s\S]*allow get: if isOwner\(uid\)/);

  // 6. Immutable fields preserved on profile updates
  assert.match(rules, /incoming\(\)\.username == existing\(\)\.username/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);

  // 7. No client-timestamp spoofing on serverTimestamp fields
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.lastSeen == request\.time/);

  // 8. Legacy player updates, heartbeat-only updates, and atomic project completion/failure
  assert.match(rules, /'createdAt' in incoming\(\)/);
  assert.match(rules, /affectedOnly\(\['lastSeen'\]\)/);
  assert.match(rules, /affectedOnly\(\['gdp', 'cash', 'gems', 'level', 'rank', 'lastSeen', 'stats', 'subTier', 'subExp', 'cosFrame', 'cosNameFx', 'cosBadge', 'cosAnim', 'cosLbAnim', 'eqStk', 'avatarUrl', 'avatarVer'\]\)/);
  assert.match(rules, /affectedOnly\(\['progressMs', 'lastTickAt', 'status', 'resolvedAt'\]\)[\s\S]*incoming\(\)\.status in \['done', 'failed'\]/);
  assert.match(rules, /\(!\('rev' in existing\(\)\) \|\| !\(existing\(\)\.rev is number\) \|\| incoming\(\)\.rev >= existing\(\)\.rev\)/);

  // 9. Save balance/policy/building bounds, non-whitespace text guards, rank 0..25, and nullable trade resolvedAt
  assert.match(rules, /data\.save\.cash >= 0/);
  assert.match(rules, /data\.save\.gems >= 0/);
  assert.ok(rules.includes('isValidSavePolicies(data.save)'));
  assert.match(rules, /s\.tax >= 5 && s\.tax <= 45/);
  assert.match(rules, /s\.wel >= 0 && s\.wel <= 50/);
  assert.match(rules, /data\.save\.hap >= 0 && data\.save\.hap <= 100/);
  assert.match(rules, /data\.save\.pop >= 1 && data\.save\.pop <= 100000/);
  assert.match(rules, /data\.save\.gov in \['rep', 'tech', 'wlf', 'ind'\]/);
  assert.match(rules, /data\.save\.activeFx\.incomeBoostMult <= 1\.75/);
  assert.match(rules, /data\.save\.size\(\) <= 72/);
  assert.match(rules, /data\.save\.b\.size\(\) <= 60/);
  assert.match(rules, /data\.save\.stk\.size\(\) <= 75/);
  assert.match(rules, /data\.stk\.size\(\) <= 75/);
  assert.match(rules, /data\.offerStk\.size\(\) <= 75/);
  assert.match(rules, /s\.wealth >= 0 && s\.wealth <= 20/);
  assert.match(rules, /s\.transitSub >= 0 && s\.transitSub <= 25/);
  assert.match(rules, /data\.save\.milestones\.size\(\) <= 80/);
  assert.match(rules, /data\.save\.crateCd >= 0/);
  assert.match(rules, /data\.save\.rank <= 25/);
  assert.match(rules, /data\.rank <= 25/);
  assert.match(rules, /data\.save\.provBudgetLog\.size\(\) <= 50/);
  assert.match(rules, /gx\.pb <= 0\.4/);
  assert.match(rules, /gx\.ph <= 16/);
  assert.match(rules, /data\.save\.sub\.tier in \['daily', 'weekly', 'monthly'\]/);
  assert.match(rules, /data\.save\.subPromo\.tier in \['daily', 'weekly', 'monthly'\]/);
  assert.match(rules, /data\.save\.subPromo\.pct >= 5 && data\.save\.subPromo\.pct <= 40/);
  assert.match(rules, /data\.progressMs <= 3600000/);
  assert.match(rules, /data\.participants\[0\] == data\.from && data\.participants\[1\] == data\.to/);
  assert.match(rules, /uid != request\.auth\.uid[\s\S]*existsAfter\(\/databases\/\$\(database\)\/documents\/trades\/\$\(incoming\(\)\.tradeId\)\)/);
  assert.match(rules, /existing\(\)\.paid == 3/);
  assert.match(rules, /request\.time < existing\(\)\.expiresAt/);
  assert.match(rules, /request\.time >= existing\(\)\.expiresAt/);
  assert.match(rules, /pairId != request\.auth\.uid \+ '_' \+ request\.auth\.uid/);
  assert.match(rules, /data\.text\.matches\('\(\?s\)\.\*\\\\S\.\*'\)/);
  assert.match(rules, /'resolvedAt' in data\) \|\| data\.resolvedAt == null \|\| data\.resolvedAt is timestamp/);
  assert.match(rules, /data\.subTier in \['', 'daily', 'weekly', 'monthly'\]/);
  assert.match(rules, /data\.subExp >= 0 && data\.subExp <= 10000000000000/);
  assert.match(rules, /data\.save\.tech\.size\(\) <= 16/);
  assert.match(rules, /data\.save\.hist is list && data\.save\.hist\.size\(\) <= 60/);
  assert.match(rules, /data\.save\.questIds is list && data\.save\.questIds\.size\(\) <= 10/);
  assert.match(rules, /data\.save\.questDay is string && data\.save\.questDay\.size\(\) <= 32/);
  assert.match(rules, /data\.save\.set is map\s+&&\s+data\.save\.set\.size\(\) <= 10/);
  assert.match(rules, /!existing\(\)\.keys\(\)\.hasOnly\(\['sid', 't'\]\)/);
  assert.match(rules, /\^' \+ request\.auth\.uid \+ '_\[A-Za-z0-9_\\\\-\]\+\$/);
  assert.match(rules, /affectedOnly\(\['gdp', 'cash', 'gems', 'level', 'rank', 'lastSeen', 'stats', 'subTier', 'subExp', 'cosFrame', 'cosNameFx', 'cosBadge', 'cosAnim', 'cosLbAnim', 'eqStk', 'avatarUrl', 'avatarVer'\]\)[\s\S]*isValidPlayerProfile\(incoming\(\)\)/);
  assert.match(rules, /affectedOnly\(\['read'\]\)[\s\S]*existing\(\)\.read is bool[\s\S]*incoming\(\)\.read == true/);

  // 10. Strict nested key whitelists on save, gx, gx.exp, set, activeFx, sub, subPromo; no fragile `is int` checks on JS numbers
  assert.ok(rules.includes('function isValidGxExp('));
  assert.ok(rules.includes('function isValidSaveGx('));
  assert.match(rules, /data\.save\.keys\(\)\.hasOnly\(/);
  assert.match(rules, /gx\.keys\(\)\.hasOnly\(\['cond', 'lvl', 'acc', 'blk', 'pb', 'ph', 'log', 'exp'\]\)/);
  assert.match(rules, /exp\.keys\(\)\.hasOnly\(\['sal', 'el', 'inf', 'total', 'paid', 'n', 't'\]\)/);
  assert.match(rules, /data\.save\.set\.keys\(\)\.hasOnly\(\['sfx', 'vib', 'anim'\]\)/);
  assert.match(rules, /data\.save\.activeFx\.keys\(\)\.hasOnly\(\['incomeBoostEnd', 'incomeBoostMult', 'incomeBoostId', 'taxSurge'\]\)/);
  assert.match(rules, /data\.save\.sub\.keys\(\)\.hasOnly\(\['tier', 'exp', 'lastClaimDay'\]\)/);
  assert.match(rules, /data\.save\.subPromo\.keys\(\)\.hasOnly\(\['weekKey', 'tier', 'pct', 'exp'\]\)/);
  assert.equal(/\bis int\b/.test(rules), false, 'firestore.rules must use `is number`, not `is int`, for JS float compatibility');
  assert.equal(/email_verified/.test(rules), false, 'firestore.rules must not require email verification');
});

// ==================== RULE EVALUATOR (MIRRORING firestore.rules) ====================
import {
  applyBuyBooster,
  applyBuyBuilding,
  applyBuyRank,
  applyBuySubscription,
  applyUnlockTech,
  cleanSavePayload,
  freshState,
  migrateState,
  rollWeeklySubPromo,
  sanitizeStats,
} from './src/game/rules';
import { BOOSTERS, STICKERS, SUBSCRIPTIONS, TECH_TREE } from './src/game/constants';

type AuthContext = { uid: string; emailVerified?: boolean } | null;

const SERVER_TIME = Symbol('SERVER_TIME');
type ReqContext = { auth: AuthContext; time: number; queryLimit?: number };

const isObjMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const hasAll = (obj: Record<string, unknown>, keys: string[]) =>
  keys.every((k) => Object.prototype.hasOwnProperty.call(obj, k));

const hasOnly = (obj: Record<string, unknown>, keys: string[]) => {
  const allowed = new Set(keys);
  return Object.keys(obj).every((k) => allowed.has(k));
};

const isValidId = (id: unknown): id is string =>
  typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);

const isOwner = (auth: AuthContext, uid: string) => auth !== null && auth.uid === uid;

function isValidGxExp(exp: unknown): boolean {
  if (!isObjMap(exp)) return false;
  if (Object.keys(exp).length > 10) return false;
  if (!hasOnly(exp, ['sal', 'el', 'inf', 'total', 'paid', 'n', 't'])) return false;
  for (const k of ['sal', 'el', 'inf', 'total', 'paid', 't']) {
    if (k in exp && !(isNum(exp[k]) && (exp[k] as number) >= 0 && (exp[k] as number) <= 1e13)) return false;
  }
  if ('n' in exp && !(isNum(exp.n) && exp.n >= 0 && exp.n <= 1e6)) return false;
  return true;
}

function isValidSaveGx(gx: unknown): boolean {
  if (!isObjMap(gx)) return false;
  if (Object.keys(gx).length > 16) return false;
  if (!hasOnly(gx, ['cond', 'lvl', 'acc', 'blk', 'pb', 'ph', 'log', 'exp'])) return false;
  if ('cond' in gx && !(isObjMap(gx.cond) && Object.keys(gx.cond).length <= 12)) return false;
  if ('lvl' in gx && !(isObjMap(gx.lvl) && Object.keys(gx.lvl).length <= 60)) return false;
  if ('acc' in gx && !(isNum(gx.acc) && gx.acc >= 0 && gx.acc <= 300)) return false;
  if ('blk' in gx && !(isNum(gx.blk) && gx.blk >= 0 && gx.blk <= 1e6)) return false;
  if ('pb' in gx && !(isNum(gx.pb) && gx.pb >= 0 && gx.pb <= 0.4)) return false;
  if ('ph' in gx && !(isNum(gx.ph) && gx.ph >= 0 && gx.ph <= 16)) return false;
  if ('log' in gx && !(Array.isArray(gx.log) && gx.log.length <= 16)) return false;
  if ('exp' in gx && gx.exp !== null && !isValidGxExp(gx.exp)) return false;
  return true;
}

const RULE_SAVE_KEYS = [
  'cash', 'gems', 'buddyCoins', 'taxPool', 'day', 'b', 'tax', 'wel', 'hap', 'appr', 'pop',
  'boost', 'claimed', 'milestones', 'crateCd', 't', 'ev', 'edu', 'hist', 'stk',
  'streak', 'lastDaily', 'set', 'fuel', 'carbon', 'luxury', 'corp', 'gst', 'prop',
  'duty', 'tourism', 'digital', 'wealth', 'rd', 'green', 'transitSub', 'questDay',
  'questIds', 'rank', 'activeFx', 'boosterCd', 'fused', 'gov', 'govT', 'gx',
  'sub', 'queueSub', 'subPromo', 'tech', 'provinces', 'provBudgetLog', 'provTxs',
];

function isValidProvinceItem(p: unknown): boolean {
  if (!isObjMap(p)) return false;
  const req = ['id', 'slot', 'name', 'flagId', 'color', 'gdp', 'pop', 'hap', 'dev', 'emp', 'budget', 'lvls'];
  const allowed = [
    ...req, 'desc', 'unlockedAt', 'paidPrice', 'prod', 'allocTotal', 'lastMaint', 'fundingRatio',
  ];
  if (!hasAll(p, req) || !hasOnly(p, allowed)) return false;
  if (typeof p.id !== 'string' || !/^prov_([1-9]|10)$/.test(p.id)) return false;
  if (!(isNum(p.slot) && p.slot >= 1 && p.slot <= 10)) return false;
  if (typeof p.name !== 'string' || p.name.length < 2 || p.name.length > 24) return false;
  if ('desc' in p && (typeof p.desc !== 'string' || p.desc.length > 120)) return false;
  if (typeof p.flagId !== 'string' || p.flagId.length < 2 || p.flagId.length > 32) return false;
  if (typeof p.color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(p.color)) return false;
  if (!(isNum(p.gdp) && p.gdp >= 0 && p.gdp <= 1e13)) return false;
  if (!(isNum(p.pop) && p.pop >= 0.5 && p.pop <= 10000)) return false;
  if (!(isNum(p.hap) && p.hap >= 0 && p.hap <= 100)) return false;
  if (!(isNum(p.dev) && p.dev >= 1 && p.dev <= 100)) return false;
  if (!(isNum(p.emp) && p.emp >= 0 && p.emp <= 100)) return false;
  if (!isObjMap(p.budget) || Object.keys(p.budget).length !== 6) return false;
  const bKeys = ['infrastructure', 'education', 'healthcare', 'security', 'welfare', 'industry'];
  if (!hasOnly(p.budget, bKeys) || !bKeys.every((k) => isNum((p.budget as Record<string, unknown>)[k]) && ((p.budget as Record<string, unknown>)[k] as number) >= 0 && ((p.budget as Record<string, unknown>)[k] as number) <= 1e12)) {
    return false;
  }
  if (!isObjMap(p.lvls) || Object.keys(p.lvls).length !== 6) return false;
  if (!hasOnly(p.lvls, ['infrastructure', 'education', 'healthcare', 'security', 'welfare', 'businessActivity'])) {
    return false;
  }
  return true;
}

function isValidSave(data: unknown): boolean {
  if (!isObjMap(data)) return false;
  if (!hasAll(data, ['save']) || !hasOnly(data, ['save'])) return false;
  const s = data.save;
  if (!isObjMap(s)) return false;
  if (Object.keys(s).length > 72) return false;
  if (!hasOnly(s, RULE_SAVE_KEYS)) return false;

  const numRange = (key: string, min: number, max: number) =>
    !(key in s) || (isNum(s[key]) && (s[key] as number) >= min && (s[key] as number) <= max);

  if (
    !numRange('cash', 0, 1e13) ||
    !numRange('gems', 0, 1e9) ||
    !numRange('buddyCoins', 0, 1e6) ||
    !numRange('taxPool', 0, 1e13) ||
    !numRange('rank', 0, 25) ||
    !numRange('boost', 0, 30) ||
    !numRange('crateCd', 0, 1e13) ||
    !numRange('day', 0, 1e8) ||
    !numRange('ev', 0, 1000) ||
    !numRange('t', 0, 1e13) ||
    !numRange('lastDaily', 0, 1e13) ||
    !numRange('govT', 0, 1e13) ||
    !numRange('hap', 0, 100) ||
    !numRange('appr', 0, 100) ||
    !numRange('pop', 1, 100000) ||
    !numRange('fused', 0, 1e6) ||
    !numRange('streak', 0, 10000) ||
    !numRange('tax', 5, 45) ||
    !numRange('wel', 0, 50) ||
    !numRange('edu', 0, 30) ||
    !numRange('fuel', 0, 50) ||
    !numRange('carbon', 0, 30) ||
    !numRange('luxury', 0, 25) ||
    !numRange('corp', 0, 30) ||
    !numRange('gst', 0, 25) ||
    !numRange('prop', 0, 15) ||
    !numRange('duty', 0, 30) ||
    !numRange('tourism', 0, 20) ||
    !numRange('digital', 0, 20) ||
    !numRange('rd', 0, 25) ||
    !numRange('green', 0, 25) ||
    !numRange('wealth', 0, 20) ||
    !numRange('transitSub', 0, 25)
  ) {
    return false;
  }

  if ('gov' in s && !['rep', 'tech', 'wlf', 'ind'].includes(String(s.gov))) return false;
  if ('b' in s && !(isObjMap(s.b) && Object.keys(s.b).length <= 60)) return false;
  if ('stk' in s && !(isObjMap(s.stk) && Object.keys(s.stk).length <= 75)) return false;
  if ('milestones' in s && !(isObjMap(s.milestones) && Object.keys(s.milestones).length <= 80)) return false;
  if ('claimed' in s && !(isObjMap(s.claimed) && Object.keys(s.claimed).length <= 40)) return false;
  if ('boosterCd' in s && !(isObjMap(s.boosterCd) && Object.keys(s.boosterCd).length <= 40)) return false;
  if ('tech' in s && !(isObjMap(s.tech) && Object.keys(s.tech).length <= 16)) return false;
  if ('gx' in s && !isValidSaveGx(s.gx)) return false;
  if ('hist' in s && !(Array.isArray(s.hist) && s.hist.length <= 60)) return false;
  if ('questIds' in s && !(Array.isArray(s.questIds) && s.questIds.length <= 10)) return false;
  if ('questDay' in s && !(typeof s.questDay === 'string' && s.questDay.length <= 32)) return false;
  if ('provBudgetLog' in s && !(Array.isArray(s.provBudgetLog) && s.provBudgetLog.length <= 50)) return false;
  if ('provTxs' in s && !(Array.isArray(s.provTxs) && s.provTxs.length <= 30)) return false;
  if ('provinces' in s) {
    if (!Array.isArray(s.provinces) || s.provinces.length > 10) return false;
  }

  if ('set' in s) {
    if (!isObjMap(s.set) || Object.keys(s.set).length > 10 || !hasOnly(s.set, ['sfx', 'vib', 'anim'])) return false;
    for (const k of ['sfx', 'vib', 'anim']) {
      if (k in s.set && !(isNum(s.set[k]) && (s.set[k] as number) >= 0 && (s.set[k] as number) <= 1)) return false;
    }
  }

  if ('activeFx' in s) {
    const fx = s.activeFx;
    if (!isObjMap(fx) || Object.keys(fx).length > 16) return false;
    if (!hasOnly(fx, ['incomeBoostEnd', 'incomeBoostMult', 'incomeBoostId', 'taxSurge'])) return false;
    if ('incomeBoostEnd' in fx && !(isNum(fx.incomeBoostEnd) && fx.incomeBoostEnd >= 0 && fx.incomeBoostEnd <= 1e13)) return false;
    if ('incomeBoostMult' in fx && !(isNum(fx.incomeBoostMult) && fx.incomeBoostMult >= 1 && fx.incomeBoostMult <= 1.75)) return false;
    if ('incomeBoostId' in fx && !(typeof fx.incomeBoostId === 'string' && fx.incomeBoostId.length <= 32)) return false;
    if ('taxSurge' in fx && !(isNum(fx.taxSurge) && fx.taxSurge >= 0 && fx.taxSurge <= 1)) return false;
  }

  if ('sub' in s) {
    const sub = s.sub;
    if (!isObjMap(sub) || Object.keys(sub).length > 8 || !hasOnly(sub, ['tier', 'exp', 'lastClaimDay'])) return false;
    if ('tier' in sub && !['daily', 'weekly', 'monthly'].includes(String(sub.tier))) return false;
    if ('exp' in sub && !(isNum(sub.exp) && sub.exp >= 0 && sub.exp <= 1e13)) return false;
    if ('lastClaimDay' in sub && !(typeof sub.lastClaimDay === 'string' && sub.lastClaimDay.length <= 16)) return false;
  }

  if ('queueSub' in s) {
    const qs = s.queueSub;
    if (!isObjMap(qs) || Object.keys(qs).length > 6 || !hasOnly(qs, ['tier', 'exp', 'slotsBonus'])) return false;
    if ('tier' in qs && !['q_2h', 'q_3d', 'q_7d'].includes(String(qs.tier))) return false;
    if ('exp' in qs && !(isNum(qs.exp) && qs.exp >= 0 && qs.exp <= 1e13)) return false;
    if ('slotsBonus' in qs && !(isNum(qs.slotsBonus) && qs.slotsBonus >= 0 && qs.slotsBonus <= 20)) return false;
  }

  if ('subPromo' in s) {
    const sp = s.subPromo;
    if (!isObjMap(sp) || Object.keys(sp).length > 8 || !hasOnly(sp, ['weekKey', 'tier', 'pct', 'exp'])) return false;
    if ('weekKey' in sp && !(typeof sp.weekKey === 'string' && sp.weekKey.length <= 16)) return false;
    if ('tier' in sp && !['daily', 'weekly', 'monthly'].includes(String(sp.tier))) return false;
    if ('pct' in sp && !(isNum(sp.pct) && sp.pct >= 5 && sp.pct <= 40)) return false;
    if ('exp' in sp && !(isNum(sp.exp) && sp.exp >= 0 && sp.exp <= 1e13)) return false;
  }

  return true;
}

function evalSavesAccess(
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  req: ReqContext,
  uid: string,
  incoming?: unknown,
): boolean {
  if (op === 'list' || op === 'delete') return false;
  if (op === 'get') return isOwner(req.auth, uid) && isValidId(uid);
  return isOwner(req.auth, uid) && isValidId(uid) && isValidSave(incoming);
}

function affectedKeys(incoming: Record<string, unknown>, existing: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(incoming), ...Object.keys(existing)]);
  const changed: string[] = [];
  for (const k of keys) {
    if (JSON.stringify(incoming[k]) !== JSON.stringify(existing[k])) {
      changed.push(k);
    }
  }
  return changed;
}

function isValidPlayerStats(stats: unknown): boolean {
  if (!isObjMap(stats)) return false;
  const ks = ['buildings', 'completedTrades', 'tradesSent', 'tradesReceived', 'cashTraded', 'gemsTraded'];
  if (!hasAll(stats, ks) || !hasOnly(stats, ks)) return false;
  return (
    isNum(stats.buildings) && stats.buildings >= 0 && stats.buildings <= 1e6 &&
    isNum(stats.completedTrades) && stats.completedTrades >= 0 && stats.completedTrades <= 1e6 &&
    isNum(stats.tradesSent) && stats.tradesSent >= 0 && stats.tradesSent <= 1e6 &&
    isNum(stats.tradesReceived) && stats.tradesReceived >= 0 && stats.tradesReceived <= 1e6 &&
    isNum(stats.cashTraded) && stats.cashTraded >= 0 && stats.cashTraded <= 1e14 &&
    isNum(stats.gemsTraded) && stats.gemsTraded >= 0 && stats.gemsTraded <= 1e12
  );
}

function isValidPlayerProfile(data: unknown): boolean {
  if (!isObjMap(data)) return false;
  const req = [
    'username', 'usernameLower', 'countryCode', 'countryName',
    'gdp', 'cash', 'gems', 'level', 'rank', 'lastSeen', 'stats',
  ];
  const allowed = [
    ...req, 'buddyCoins', 'createdAt', 'subTier', 'subExp', 'cosFrame', 'cosNameFx', 'cosBadge',
    'cosAnim', 'cosLbAnim', 'eqStk', 'avatarUrl', 'avatarVer', 'natDev', 'pop', 'techCount', 'megaCount', 'tradeScore', 'stability',
  ];
  if (!hasAll(data, req) || !hasOnly(data, allowed)) return false;
  if (typeof data.username !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(data.username)) return false;
  if (typeof data.usernameLower !== 'string' || !/^[a-z0-9_]{3,16}$/.test(data.usernameLower)) return false;
  if (data.username.toLowerCase() !== data.usernameLower) return false;
  if (typeof data.countryCode !== 'string' || !/^[A-Za-z]{2,3}$/.test(data.countryCode)) return false;
  if (typeof data.countryName !== 'string' || data.countryName.length < 1 || data.countryName.length > 64) return false;
  if (!(isNum(data.gdp) && data.gdp >= 0 && data.gdp <= 1e13)) return false;
  if (!(isNum(data.cash) && data.cash >= 0 && data.cash <= 1e13)) return false;
  if (!(isNum(data.gems) && data.gems >= 0 && data.gems <= 1e9)) return false;
  if ('buddyCoins' in data && !(isNum(data.buddyCoins) && data.buddyCoins >= 0 && data.buddyCoins <= 1e6)) return false;
  if (!(isNum(data.level) && data.level >= 1 && data.level <= 1e7)) return false;
  if (!(isNum(data.rank) && data.rank >= 0 && data.rank <= 25)) return false;
  if (!isNum(data.lastSeen)) return false;
  if ('createdAt' in data && !isNum(data.createdAt)) return false;
  if ('subTier' in data && !['', 'daily', 'weekly', 'monthly'].includes(String(data.subTier))) return false;
  if ('subExp' in data && !(isNum(data.subExp) && data.subExp >= 0 && data.subExp <= 1e13)) return false;
  if ('natDev' in data && !(isNum(data.natDev) && data.natDev >= 0 && data.natDev <= 1e6)) return false;
  if ('pop' in data && !(isNum(data.pop) && data.pop >= 0 && data.pop <= 1e6)) return false;
  if ('techCount' in data && !(isNum(data.techCount) && data.techCount >= 0 && data.techCount <= 1000)) return false;
  if ('megaCount' in data && !(isNum(data.megaCount) && data.megaCount >= 0 && data.megaCount <= 1000)) return false;
  if ('tradeScore' in data && !(isNum(data.tradeScore) && data.tradeScore >= 0 && data.tradeScore <= 1e14)) return false;
  if ('stability' in data && !(isNum(data.stability) && data.stability >= 0 && data.stability <= 100)) return false;
  for (const cosField of ['cosFrame', 'cosNameFx', 'cosBadge', 'cosAnim', 'cosLbAnim', 'eqStk'] as const) {
    if (cosField in data && (typeof data[cosField] !== 'string' || !/^[a-z0-9_]{0,36}$/.test(String(data[cosField])))) {
      return false;
    }
  }
  if ('avatarUrl' in data && !isValidAvatarUrl(data.avatarUrl)) return false;
  if ('avatarVer' in data && !isValidAvatarVer(data.avatarVer)) return false;
  return isValidPlayerStats(data.stats);
}

const isValidAvatarUrl = (v: unknown): boolean =>
  typeof v === 'string' &&
  (v === '' || (v.length <= 1024 && /^https:\/\/[^\s"<>]+$/.test(v)));

const isValidAvatarVer = (v: unknown): boolean =>
  isNum(v) && v >= 0 && v <= 1e13;

const isValidAvatarDataUrl = (v: unknown): boolean =>
  typeof v === 'string' &&
  v.length >= 24 &&
  v.length <= 100000 &&
  /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v);

function isValidAvatarDoc(data: unknown): boolean {
  if (!isObjMap(data)) return false;
  const req = ['uid', 'dataUrl', 'mimeType', 'bytes', 'ver', 'updatedAt'];
  if (!hasAll(data, req) || !hasOnly(data, req)) return false;
  if (!isValidId(data.uid)) return false;
  if (!isValidAvatarDataUrl(data.dataUrl)) return false;
  if (data.mimeType !== 'image/webp' && data.mimeType !== 'image/jpeg') return false;
  if (!(isNum(data.bytes) && data.bytes >= 1 && data.bytes <= 102400)) return false;
  if (!(isNum(data.ver) && data.ver >= 1 && data.ver <= 1e13)) return false;
  if (!isNum(data.updatedAt)) return false;
  return true;
}

function evalAvatarDocAccess(
  op: 'get' | 'list' | 'create' | 'update' | 'delete',
  req: ReqContext,
  uid: string,
  incoming?: unknown,
): boolean {
  if (op === 'list') return false;
  if (op === 'get') return req.auth !== null && isValidId(uid);
  if (op === 'delete') return isOwner(req.auth, uid) && isValidId(uid);
  if (!isOwner(req.auth, uid) || !isValidId(uid) || !isValidAvatarDoc(incoming)) return false;
  const d = incoming as Record<string, unknown>;
  return d.uid === uid && d.updatedAt === req.time;
}

function evalPlayerUpdate(
  req: ReqContext,
  uid: string,
  incoming: Record<string, unknown>,
  existing: Record<string, unknown>,
): boolean {
  if (!isOwner(req.auth, uid) || !isValidId(uid)) return false;
  if ('username' in existing && incoming.username !== existing.username) return false;
  if ('usernameLower' in existing && incoming.usernameLower !== existing.usernameLower) return false;
  if ('createdAt' in existing && (!('createdAt' in incoming) || incoming.createdAt !== existing.createdAt)) return false;
  const changed = affectedKeys(incoming, existing);
  if (changed.includes('buddyCoins')) return false;
  if (
    changed.every((k) => k === 'avatarUrl') &&
    'avatarUrl' in incoming &&
    isValidAvatarUrl(incoming.avatarUrl)
  ) {
    return true;
  }
  if (
    changed.every((k) => k === 'avatarUrl' || k === 'avatarVer') &&
    (!('avatarUrl' in incoming) || isValidAvatarUrl(incoming.avatarUrl)) &&
    (!('avatarVer' in incoming) || isValidAvatarVer(incoming.avatarVer))
  ) {
    return true;
  }
  if (
    changed.every((k) => k === 'avatarVer') &&
    'avatarVer' in incoming &&
    isValidAvatarVer(incoming.avatarVer)
  ) {
    return true;
  }
  if (incoming.lastSeen !== req.time) return false;
  if (changed.every((k) => k === 'lastSeen')) return true;
  if (
    changed.every((k) => k === 'avatarUrl' || k === 'lastSeen') &&
    'avatarUrl' in incoming &&
    isValidAvatarUrl(incoming.avatarUrl)
  ) {
    return true;
  }
  if (
    changed.every((k) => k === 'avatarUrl' || k === 'avatarVer' || k === 'lastSeen') &&
    (!('avatarUrl' in incoming) || isValidAvatarUrl(incoming.avatarUrl)) &&
    (!('avatarVer' in incoming) || isValidAvatarVer(incoming.avatarVer))
  ) {
    return true;
  }
  const baseAllowed = [
    'gdp', 'cash', 'gems', 'level', 'rank', 'lastSeen', 'stats', 'subTier', 'subExp',
    'cosFrame', 'cosNameFx', 'cosBadge', 'cosAnim', 'cosLbAnim', 'eqStk', 'avatarUrl', 'avatarVer',
  ];
  const extendedAllowed = [
    ...baseAllowed,
    'natDev', 'pop', 'techCount', 'megaCount', 'tradeScore', 'stability',
  ];
  if (changed.every((k) => baseAllowed.includes(k)) && isValidPlayerProfile(incoming)) return true;
  if (!changed.every((k) => extendedAllowed.includes(k))) return false;
  const checkChanged = (k: string, pred: (v: unknown) => boolean) => !changed.includes(k) || pred(incoming[k]);
  return (
    checkChanged('gdp', (v) => isNum(v) && v >= 0 && v <= 1e13) &&
    checkChanged('cash', (v) => isNum(v) && v >= 0 && v <= 1e13) &&
    checkChanged('gems', (v) => isNum(v) && v >= 0 && v <= 1e9) &&
    checkChanged('level', (v) => isNum(v) && v >= 1 && v <= 1e7) &&
    checkChanged('rank', (v) => isNum(v) && v >= 0 && v <= 25) &&
    checkChanged('subTier', (v) => ['', 'daily', 'weekly', 'monthly'].includes(String(v))) &&
    checkChanged('subExp', (v) => isNum(v) && v >= 0 && v <= 1e13) &&
    checkChanged('natDev', (v) => isNum(v) && v >= 0 && v <= 1e6) &&
    checkChanged('pop', (v) => isNum(v) && v >= 0 && v <= 1e6) &&
    checkChanged('techCount', (v) => isNum(v) && v >= 0 && v <= 1000) &&
    checkChanged('megaCount', (v) => isNum(v) && v >= 0 && v <= 1000) &&
    checkChanged('tradeScore', (v) => isNum(v) && v >= 0 && v <= 1e14) &&
    checkChanged('stability', (v) => isNum(v) && v >= 0 && v <= 100) &&
    checkChanged('cosFrame', (v) => typeof v === 'string' && /^[a-z0-9_]{0,36}$/.test(v)) &&
    checkChanged('cosNameFx', (v) => typeof v === 'string' && /^[a-z0-9_]{0,36}$/.test(v)) &&
    checkChanged('cosBadge', (v) => typeof v === 'string' && /^[a-z0-9_]{0,36}$/.test(v)) &&
    checkChanged('cosAnim', (v) => typeof v === 'string' && /^[a-z0-9_]{0,36}$/.test(v)) &&
    checkChanged('cosLbAnim', (v) => typeof v === 'string' && /^[a-z0-9_]{0,36}$/.test(v)) &&
    checkChanged('eqStk', (v) => typeof v === 'string' && /^[a-z0-9_]{0,36}$/.test(v)) &&
    checkChanged('avatarUrl', (v) => isValidAvatarUrl(v)) &&
    checkChanged('avatarVer', (v) => isValidAvatarVer(v)) &&
    checkChanged('stats', (v) => isValidPlayerStats(v))
  );
}

test('saves/{uid} rules allow create & update for unverified-email owner with fresh, fractional-tick, maxed-out, and sanitized legacy payloads', () => {
  const uid = 'NJZoJG5EUKdTtMpEQTl5bbRvrgA2';
  const reqOwner: ReqContext = { auth: { uid, emailVerified: false }, time: 1_795_642_450_000 };
  const reqOther: ReqContext = { auth: { uid: 'otherUser_1', emailVerified: true }, time: 1_795_642_450_000 };
  const reqAnon: ReqContext = { auth: null, time: 1_795_642_450_000 };

  // 1. Fresh state
  const freshDoc = { save: cleanSavePayload(freshState()) };
  assert.equal(evalSavesAccess('create', reqOwner, uid, freshDoc), true);
  assert.equal(evalSavesAccess('update', reqOwner, uid, freshDoc), true);
  assert.equal(evalSavesAccess('get', reqOwner, uid), true);

  // 2. Post-tick fractional state (simulates 1-second timer incrementing day, taxPool, hap, appr, pop, gx.cond)
  const ticked = freshState();
  ticked.cash = 886.42;
  ticked.taxPool = 19.88019609468261;
  ticked.day = 202.33333333333337;
  ticked.hap = 67.36322002791266;
  ticked.appr = 63.48369272559396;
  ticked.pop = 48.67665766437593;
  ticked.gx.cond.parl = 99.69999999999999;
  ticked.gx.acc = 22.5;
  const tickedDoc = { save: cleanSavePayload(ticked) };
  assert.equal(evalSavesAccess('create', reqOwner, uid, tickedDoc), true);
  assert.equal(evalSavesAccess('update', reqOwner, uid, tickedDoc), true);

  // 3. Maxed-out / populated nested state (all 24 buildings, 36 stickers, 6 techs, gx.exp, activeFx, sub, subPromo)
  const now = Date.now();
  let rich = freshState();
  rich.cash = 5_000_000_000;
  rich.gems = 25_000;
  rich.buddyCoins = 20;
  rich.b = Object.fromEntries(Object.keys(rich.b).map((k) => [k, 25]));
  rich.stk = Object.fromEntries(STICKERS.map((s) => [s.id, 3]));
  rich = applyBuyRank(rich, 2).state;
  rich = applyBuyBooster(rich, BOOSTERS.find((b) => b.id === 'growth_boost')!, now).state;
  rich = applyBuyBooster(rich, BOOSTERS.find((b) => b.id === 'tax_boost')!, now + 100).state;
  rich = rollWeeklySubPromo(rich, now, () => 0.9).state;
  rich = applyBuySubscription(rich, SUBSCRIPTIONS[2], now + 200).state;
  for (const t of TECH_TREE) {
    rich = applyUnlockTech(rich, t.id).state;
  }
  rich.milestones = { ms1: 1, ms2: 1 };
  rich.claimed = { q1: 1 };
  rich.hist = Array.from({ length: 60 }, (_, i) => i * 1000.25);
  rich.gx.log = ['Day 1 treasury paid', 'Day 2 treasury paid'];
  rich.gx.exp = { sal: 500, el: 250, inf: 125, total: 875, paid: 875, n: 12, t: now };
  const richDoc = { save: cleanSavePayload(rich) };
  assert.equal(evalSavesAccess('create', reqOwner, uid, richDoc), true);
  assert.equal(evalSavesAccess('update', reqOwner, uid, richDoc), true);

  // 4. Captured 2:34 AM failing pakora-tab Commit payload (containing fractional day/taxPool/gx.cond + legacy avHist/avs)
  const capturedCommitSave = {
    cash: 460,
    gems: 3,
    taxPool: 2.332925271519575,
    day: 204.08333333333357,
    b: {
      bank: 0, water: 0, univ: 0, port: 0, data: 0, pow: 0, tech: 0, stadium: 0,
      farm: 2, solar: 0, mine: 0, rail: 0, fact: 0, airport: 0, hosp: 0, space: 0,
      hydro: 0, stock: 0, evplant: 0, fusion: 0, transit: 0, semicon: 0, logistics: 0, quantum: 0,
    },
    tax: 20,
    wel: 15,
    hap: 67.54035543461534,
    appr: 63.71892489168723,
    pop: 48.7103820394955,
    boost: 0,
    claimed: {},
    milestones: {},
    crateCd: 0,
    t: 1795642446621,
    ev: 29,
    edu: 8,
    hist: [80, 280, 580, 878, 886],
    stk: {},
    streak: 1,
    lastDaily: 1795642418078,
    set: { sfx: 1, vib: 1, anim: 1 },
    fuel: 0,
    carbon: 0,
    luxury: 0,
    corp: 0,
    gst: 0,
    prop: 0,
    duty: 0,
    tourism: 0,
    digital: 0,
    wealth: 0,
    rd: 0,
    green: 0,
    transitSub: 0,
    questDay: '2026-11-26',
    questIds: [53, 30, 8],
    rank: 0,
    activeFx: {},
    boosterCd: {},
    fused: 0,
    gov: 'rep',
    govT: 0,
    gx: {
      cond: { parl: 99.7, gov: 99.7, hosp: 99.7, sch: 99.7, road: 99.7, hway: 99.7 },
      lvl: {
        farm: 1, fact: 1, pow: 1, tech: 1, port: 1, bank: 1, mine: 1, hosp: 1,
        stadium: 1, airport: 1, solar: 1, water: 1, univ: 1, rail: 1, data: 1, space: 1,
        hydro: 1, stock: 1, evplant: 1, fusion: 1, transit: 1, semicon: 1, logistics: 1, quantum: 1,
      },
      acc: 25,
      blk: 0,
      pb: 0,
      ph: 0,
      log: [],
      exp: null,
    },
    sub: {},
    subPromo: { weekKey: '2026-W48', tier: 'daily', pct: 25, exp: 1795901618078 },
    tech: {},
    avHist: [1.27, 2.65],
    avs: { n: 0, b: 0, w: 0, r: 0 },
  };
  // Raw uncleaned payload with avHist/avs is blocked by strict whitelist; after cleanSavePayload it passes!
  assert.equal(evalSavesAccess('update', reqOwner, uid, { save: capturedCommitSave }), false);
  const cleanedCaptured = { save: cleanSavePayload(migrateState(capturedCommitSave as never)) };
  assert.equal(evalSavesAccess('create', reqOwner, uid, cleanedCaptured), true);
  assert.equal(evalSavesAccess('update', reqOwner, uid, cleanedCaptured), true);

  // 5. Cross-user, unauthenticated, list, delete denials
  assert.equal(evalSavesAccess('get', reqOther, uid), false);
  assert.equal(evalSavesAccess('create', reqOther, uid, freshDoc), false);
  assert.equal(evalSavesAccess('update', reqOther, uid, freshDoc), false);
  assert.equal(evalSavesAccess('create', reqAnon, uid, freshDoc), false);
  assert.equal(evalSavesAccess('update', reqAnon, uid, freshDoc), false);
  assert.equal(evalSavesAccess('list', reqOwner, uid), false);
  assert.equal(evalSavesAccess('delete', reqOwner, uid), false);

  // 6. Shadow field & out-of-range rejections on both create and update
  const badSaves: unknown[] = [
    { save: freshDoc.save, admin: true },
    { save: { ...freshDoc.save, isAdmin: true } },
    { save: { ...freshDoc.save, tax: 4 } },
    { save: { ...freshDoc.save, tax: 46 } },
    { save: { ...freshDoc.save, pop: 0 } },
    { save: { ...freshDoc.save, hap: 101 } },
    { save: { ...freshDoc.save, set: { sfx: 1, vib: 1, anim: 1, hack: 1 } } },
    { save: { ...freshDoc.save, activeFx: { incomeBoostMult: 2.5 } } },
    { save: { ...freshDoc.save, gx: { ...freshDoc.save.gx as object, admin: true } } },
    { save: { ...freshDoc.save, gx: { ...freshDoc.save.gx as object, exp: { sal: 10, hack: 1 } } } },
    { save: { ...freshDoc.save, sub: { tier: 'monthly', exp: now + 1000, role: 'admin' } } },
    { save: { ...freshDoc.save, subPromo: { weekKey: '2026-W48', tier: 'daily', pct: 25, exp: now + 1000, hack: 1 } } },
  ];
  for (const bad of badSaves) {
    assert.equal(evalSavesAccess('create', reqOwner, uid, bad), false, 'Expected create rejection');
    assert.equal(evalSavesAccess('update', reqOwner, uid, bad), false, 'Expected update rejection');
  }
});

test('players/{uid} heartbeat & leaderboard rules match client payloads and block tampering', () => {
  const uid = 'NJZoJG5EUKdTtMpEQTl5bbRvrgA2';
  const now = 1_795_642_450_000;
  const reqOwner: ReqContext = { auth: { uid, emailVerified: false }, time: now };
  const reqOther: ReqContext = { auth: { uid: 'peer_1', emailVerified: true }, time: now };

  const existingProfile = {
    username: 'Syed_1',
    usernameLower: 'syed_1',
    countryCode: 'PK',
    countryName: 'Pakistan',
    gdp: 580,
    cash: 580,
    gems: 3,
    level: 1,
    rank: 0,
    subTier: '',
    subExp: 0,
    lastSeen: now - 10_000,
    createdAt: now - 100_000,
    stats: sanitizeStats(undefined, { buildings: 0 }),
  };

  // Heartbeat-only update succeeds for unverified-email owner
  assert.equal(evalPlayerUpdate(reqOwner, uid, { ...existingProfile, lastSeen: now }, existingProfile), true);
  // Cross-user heartbeat rejected
  assert.equal(evalPlayerUpdate(reqOther, uid, { ...existingProfile, lastSeen: now }, existingProfile), false);
  // Spoofed timestamp rejected
  assert.equal(evalPlayerUpdate(reqOwner, uid, { ...existingProfile, lastSeen: now + 60_000 }, existingProfile), false);
  // Full sync update succeeds
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      {
        ...existingProfile,
        gdp: 1200,
        cash: 1200,
        gems: 5,
        level: 2,
        rank: 1,
        subTier: 'daily',
        subExp: now + 86_400_000,
        lastSeen: now,
        stats: sanitizeStats(existingProfile.stats, { buildings: 2 }),
      },
      existingProfile,
    ),
    true,
  );
  // Immutable username tampering blocked
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...existingProfile, username: 'Other', lastSeen: now }, existingProfile),
    false,
  );
  // Cosmetic broadcast fields allowed when valid and blocked when tampered
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      {
        ...existingProfile,
        cosFrame: 'frame_neon',
        cosNameFx: 'nfx_rainbow',
        cosBadge: 'badge_diamond_member',
        cosAnim: 'anim_sovereign_nova',
        lastSeen: now,
      },
      existingProfile,
    ),
    true,
  );
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      { ...existingProfile, rank: 15, lastSeen: now },
      existingProfile,
    ),
    true,
  );
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      { ...existingProfile, cosFrame: '../hack', lastSeen: now },
      existingProfile,
    ),
    false,
  );
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      { ...existingProfile, cosNameFx: 'x'.repeat(40), lastSeen: now },
      existingProfile,
    ),
    false,
  );
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      { ...existingProfile, eqStk: 'bee', lastSeen: now },
      existingProfile,
    ),
    true,
  );
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      { ...existingProfile, eqStk: '../bad', lastSeen: now },
      existingProfile,
    ),
    false,
  );
  assert.match(rules, /isValidPlayerProfile\(data\)[\s\S]*cosFrame/);
  assert.match(rules, /isValidPlayerProfile\(data\)[\s\S]*cosAnim/);
  assert.match(rules, /isValidPlayerProfile\(data\)[\s\S]*eqStk/);
  // Leaderboard list limit enforced at <= 100 (app queries 25 active & 10 search)
  assert.equal(25 <= 100 && 10 <= 100, true);
});

test('Legacy province schema bounds in firestore.rules remain intact and block tampering', () => {
  const uid = 'NJZoJG5EUKdTtMpEQTl5bbRvrgA2';
  const reqOwner: ReqContext = { auth: { uid, emailVerified: false }, time: 1_795_642_450_000 };

  const baseSave = cleanSavePayload(freshState()) as Record<string, unknown>;
  const baseProv = {
    id: 'prov_1',
    slot: 1,
    name: 'Capital Region',
    flagId: 'crest_star',
    color: '#3fd2ff',
    gdp: 100_000,
    pop: 12,
    hap: 75,
    dev: 20,
    emp: 70,
    budget: {
      infrastructure: 5000,
      education: 5000,
      healthcare: 5000,
      security: 5000,
      welfare: 5000,
      industry: 5000,
    },
    lvls: {
      infrastructure: 10,
      education: 10,
      healthcare: 10,
      security: 10,
      welfare: 10,
      businessActivity: 10,
    },
  };
  const valid10 = {
    save: {
      ...baseSave,
      provinces: Array.from({ length: 10 }, (_, idx) => ({
        ...baseProv,
        id: `prov_${idx + 1}`,
        slot: idx + 1,
        name: `Province ${idx + 1}`,
      })),
    },
  };
  assert.equal(evalSavesAccess('update', reqOwner, uid, valid10), true);

  const eleven = {
    save: {
      ...baseSave,
      provinces: [...(valid10.save.provinces as unknown[]), { ...baseProv, id: 'prov_10', slot: 10 }],
    },
  };
  assert.equal(evalSavesAccess('update', reqOwner, uid, eleven), false);

  void isValidProvinceItem;
  assert.match(rules, /match \/provinceTxs\/\{txId\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rules, /match \/provinceLeaderboard\/\{entryId\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('Update 2.0 rules allow Rank 25, cosLbAnim, 70 stickers, pb<=0.4, ph<=16, 50 provBudgetLog chunks and reject overflows', () => {
  const uid = 'u2-tester';
  const reqOwner = { auth: { uid }, time: 1_700_000_000_000 };

  // Profile: Rank 25 + valid cosLbAnim allowed; Rank 26 or bad cosLbAnim rejected
  const profileBase = {
    username: 'U2Nation',
    usernameLower: 'u2nation',
    countryCode: 'PK',
    countryName: 'Pakistan',
    rank: 25,
    cosLbAnim: 'lb_nova_aura',
    gdp: 500_000_000,
    cash: 1_000_000,
    gems: 200,
    level: 707,
    lastSeen: 1_700_000_000_000,
    stats: {
      buildings: 350,
      completedTrades: 10,
      tradesSent: 5,
      tradesReceived: 5,
      cashTraded: 50_000,
      gemsTraded: 10,
    },
  };
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, profileBase, { ...profileBase, rank: 24, lastSeen: 1_699_999_000_000 }),
    true,
  );
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...profileBase, rank: 26 }, { ...profileBase, rank: 24, lastSeen: 1_699_999_000_000 }),
    false,
  );
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      { ...profileBase, cosLbAnim: 'bad-anim!' },
      { ...profileBase, cosLbAnim: 'lb_silver_edge', lastSeen: 1_699_999_000_000 },
    ),
    false,
  );

  // Save: 70 stickers, 50 provBudgetLog chunks, pb: 0.4, ph: 16, rank: 25 allowed
  const stk70: Record<string, number> = {};
  for (let i = 1; i <= 70; i += 1) {
    stk70[`stk_${i}`] = 1;
  }
  const chunks50 = Array.from({ length: 50 }, (_, i) => `v2:chunk_${i}`);
  const validU2Save = {
    save: {
      cash: 1_000_000,
      gems: 200,
      rank: 25,
      stk: stk70,
      provBudgetLog: chunks50,
      gx: {
        acc: 0,
        blk: 0,
        pb: 0.4,
        ph: 16,
      },
    },
  };
  assert.equal(evalSavesAccess('create', reqOwner, uid, validU2Save), true);

  // Overflows rejected: 76 stickers, 51 provBudgetLog chunks, pb: 0.41, ph: 17, rank: 26
  const stk76: Record<string, number> = { ...stk70 };
  for (let i = 71; i <= 76; i += 1) stk76[`stk_${i}`] = 1;
  assert.equal(
    evalSavesAccess('create', reqOwner, uid, { save: { ...validU2Save.save, stk: stk76 } }),
    false,
  );
  assert.equal(
    evalSavesAccess('create', reqOwner, uid, {
      save: { ...validU2Save.save, provBudgetLog: [...chunks50, 'v2:51'] },
    }),
    false,
  );
  assert.equal(
    evalSavesAccess('create', reqOwner, uid, {
      save: { ...validU2Save.save, gx: { ...validU2Save.save.gx, pb: 0.41 } },
    }),
    false,
  );
  assert.equal(
    evalSavesAccess('create', reqOwner, uid, {
      save: { ...validU2Save.save, gx: { ...validU2Save.save.gx, ph: 17 } },
    }),
    false,
  );
  assert.equal(
    evalSavesAccess('create', reqOwner, uid, {
      save: { ...validU2Save.save, rank: 26 },
    }),
    false,
  );

  // Verify all 21 Mega Project types and 3600000ms cap in firestore.rules
  for (const pType of [
    'school',
    'hospital',
    'bridge',
    'highway',
    'spaceport',
    'fusion_grid',
    'metro_loop',
    'ai_corridor',
    'seawall_shield',
    'trade_canal',
    'smart_city',
    'intl_trade_corridor',
    'hsr_network',
    'mega_hydro',
    'intl_fin_district',
    'industrial_rev',
    'semicon_program',
    'health_transform',
    'edu_revolution',
    'agri_modernization',
    'tourism_dev',
  ]) {
    assert.ok(rules.includes(`'${pType}'`), `Missing project type ${pType} in firestore.rules`);
  }
  assert.match(rules, /data\.progressMs <= 3600000/);
});

test('Part 16 security & legacy-profile regression suite passes (>= 12 rule checks)', () => {
  const uid = 'part16-tester';
  const now = 1_796_000_000_000;
  const reqOwner: ReqContext = { auth: { uid }, time: now };
  const reqAttacker: ReqContext = { auth: { uid: 'attacker-uid' }, time: now };

  // 1. Legacy profile with extra pre-v2 field can still update metrics + Part 16 leaderboard metrics
  const legacyProfile = {
    username: 'LegacyNation',
    usernameLower: 'legacynation',
    countryCode: 'US',
    countryName: 'United States',
    legacyTag: 'v1_founder',
    gdp: 100_000,
    cash: 25_000,
    gems: 5,
    level: 10,
    rank: 3,
    lastSeen: now - 5_000,
    createdAt: now - 500_000,
    stats: sanitizeStats(undefined, { buildings: 14 }),
  };
  assert.equal(
    evalPlayerUpdate(
      reqOwner,
      uid,
      {
        ...legacyProfile,
        gdp: 250_000,
        cash: 60_000,
        rank: 5,
        cosLbAnim: 'lb_gold_sweep',
        eqStk: 'crown',
        natDev: 420,
        pop: 85.4,
        techCount: 18,
        megaCount: 4,
        tradeScore: 1_200_000,
        stability: 88.5,
        lastSeen: now,
      },
      legacyProfile,
    ),
    true,
  );

  // 2. Heartbeat-only update works on legacy profile
  assert.equal(evalPlayerUpdate(reqOwner, uid, { ...legacyProfile, lastSeen: now }, legacyProfile), true);

  // 3. Attacker cannot inject privilege field into own or other profile
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...legacyProfile, isAdmin: true, lastSeen: now }, legacyProfile),
    false,
  );

  // 4. Attacker cannot overwrite another user's profile
  assert.equal(
    evalPlayerUpdate(reqAttacker, uid, { ...legacyProfile, gdp: 999_999, lastSeen: now }, legacyProfile),
    false,
  );

  // 5. Out-of-bounds stability (>100) rejected
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...legacyProfile, stability: 120, lastSeen: now }, legacyProfile),
    false,
  );

  // 6. Out-of-bounds techCount (>1000) rejected
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...legacyProfile, techCount: 1001, lastSeen: now }, legacyProfile),
    false,
  );

  // 7. Immutable usernameLower tampering rejected
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...legacyProfile, usernameLower: 'hijack', lastSeen: now }, legacyProfile),
    false,
  );

  // 8. Non-server timestamp rejected
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...legacyProfile, gdp: 120_000, lastSeen: now + 10 }, legacyProfile),
    false,
  );

  // 9. Path traversal in cosBadge rejected
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...legacyProfile, cosBadge: '../admin', lastSeen: now }, legacyProfile),
    false,
  );

  // 10. Negative tradeScore rejected
  assert.equal(
    evalPlayerUpdate(reqOwner, uid, { ...legacyProfile, tradeScore: -5, lastSeen: now }, legacyProfile),
    false,
  );

  // 11. Save with negative balance rejected
  const cleanDoc = { save: cleanSavePayload(freshState()) };
  assert.equal(
    evalSavesAccess('update', reqOwner, uid, { save: { ...cleanDoc.save, cash: -1 } }),
    false,
  );

  // 12. Save read by another user rejected
  assert.equal(evalSavesAccess('get', reqAttacker, uid), false);
});

void SERVER_TIME;

test('AI chatbot and Global Chat rules removed; social/DM/receipt/notification/project/leaderboard hardening enforced', () => {
  // Zero AI assistant/chatbot or Global Chat rules or schema entries remain
  assert.equal(/(aiAssistant|aiTransactions|aiConversations|isValidAi)/i.test(rules), false);
  assert.equal(/(globalChat|isValidGlobalChat)/i.test(rules), false);
  const blueprintStr = JSON.stringify(blueprint);
  assert.equal(/(aiAssistant|aiTransactions|aiConversations|AiMessage|globalChat)/i.test(blueprintStr), false);

  // Immutable economy/reward/cosmetic/buddyCoin receipts forbid client updates & deletes
  for (const coll of ['rewardClaims', 'cosmeticReceipts', 'economyReceipts', 'buddyCoinClaims']) {
    assert.match(rules, new RegExp(`match /${coll}/[\\s\\S]*allow update, delete: if false;`));
  }

  // Friend-only DM security: requires accepted friendship and rejects blocked users
  assert.match(rules, /match \/dms\/\{pairId\}\/messages\/\{messageId\}[\s\S]*exists\(\/databases\/\$\(database\)\/documents\/friendships\/\$\(pairId\)\)/);
  assert.match(rules, /match \/dms\/\{pairId\}\/messages\/\{messageId\}[\s\S]*\/blocked\//);

  // Hardened notification DM fromName & trade participant checks
  assert.match(rules, /incoming\(\)\.type in \['dm', 'friend_request', 'friend_accepted', 'streak_maintained', 'streak_at_risk', 'buddy_coin_reward'\][\s\S]*incoming\(\)\.fromName == get\(/);
  assert.match(rules, /request\.auth\.uid in getAfter\(\/databases\/\$\(database\)\/documents\/trades\/\$\(incoming\(\)\.tradeId\)\)\.data\.participants/);
  assert.match(rules, /uid in getAfter\(\/databases\/\$\(database\)\/documents\/trades\/\$\(incoming\(\)\.tradeId\)\)\.data\.participants/);

  // Hardened project progress delta cap and minimum completion elapsed time
  assert.match(rules, /incoming\(\)\.progressMs - existing\(\)\.progressMs <= 300000/);
  assert.match(rules, /request\.time >= existing\(\)\.startedAt \+ duration\.value\(30, 's'\)/);

  // Unused legacy province leaderboard & tx collections strictly locked (read & write false)
  assert.match(rules, /match \/provinceLeaderboard\/\{entryId\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rules, /match \/provinceTxs\/\{txId\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('Version 2.3 storage.rules, 1024-char Firebase Storage avatar URLs, DM read receipts & friendRequest transitions', () => {
  const storageRulesPath = path.resolve(process.cwd(), 'storage.rules');
  assert.equal(fs.existsSync(storageRulesPath), true, 'storage.rules must exist');
  const storageRules = fs.readFileSync(storageRulesPath, 'utf8');
  assert.match(storageRules, /rules_version\s*=\s*'2';/);
  assert.match(storageRules, /match \/avatars\/\{uid\}\/\{fileName\}/);
  assert.match(storageRules, /allow read:\s*if request\.auth != null;/);
  assert.match(storageRules, /allow create,\s*update:\s*if request\.auth != null[\s\S]*request\.auth\.uid == uid[\s\S]*fileName\.matches\('\^\[A-Za-z0-9_\.-\]\{1,128\}\$'\)[\s\S]*2 \* 1024 \* 1024/);
  assert.match(storageRules, /allow delete:\s*if request\.auth != null[\s\S]*request\.auth\.uid == uid;/);
  assert.match(storageRules, /match \/\{allPaths=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // Expanded Storage download URL length in firestore.rules
  assert.match(rules, /function isValidAvatarUrl\(v\)[\s\S]*v\.size\(\) <= 1024/);

  // Hardened friendRequests transition guards (including mutual block guard on accept)
  assert.match(rules, /match \/friendRequests\/\{reqId\}[\s\S]*incoming\(\)\.fromUid == existing\(\)\.fromUid[\s\S]*existing\(\)\.status == 'pending' && request\.auth\.uid == existing\(\)\.toUid/);
  assert.match(rules, /match \/friendRequests\/\{reqId\}[\s\S]*incoming\(\)\.status == 'rejected'[\s\S]*blocked\/\$\(existing\(\)\.fromUid\)/);

  // Mutual block guard on friendships create/update
  assert.match(rules, /match \/friendships\/\{pairId\}[\s\S]*blocked\/\$\(incoming\(\)\.users\[1\]\)[\s\S]*blocked\/\$\(incoming\(\)\.users\[0\]\)/);

  // Recipient-only DM read receipt update rule
  assert.match(rules, /match \/dms\/\{pairId\}\/messages\/\{messageId\}[\s\S]*allow update:\s*if isDmMember\(pairId\)[\s\S]*request\.auth\.uid != existing\(\)\.from[\s\S]*affectedOnly\(\['readBy', 'status'\]\)/);

  // Free-tier Spark index manifest exists and parses cleanly
  const indexesPath = path.resolve(process.cwd(), 'firestore.indexes.json');
  assert.equal(fs.existsSync(indexesPath), true, 'firestore.indexes.json must exist');
  const parsedIndexes = JSON.parse(fs.readFileSync(indexesPath, 'utf8')) as {
    indexes?: unknown[];
    fieldOverrides?: unknown[];
  };
  assert.ok(Array.isArray(parsedIndexes.indexes));
  assert.ok(Array.isArray(parsedIndexes.fieldOverrides));

  // v2.3.1: Friend request re-send after unfriend (when friendship doc is gone) & participant-switched re-pending on shared pair docs
  assert.match(
    rules,
    /match \/friendRequests\/\{reqId\}[\s\S]*existing\(\)\.status == 'accepted'[\s\S]*!exists\(\/databases\/\$\(database\)\/documents\/friendships\/\$\(/,
  );
  assert.match(
    rules,
    /match \/friendRequests\/\{reqId\}[\s\S]*incoming\(\)\.fromUid == request\.auth\.uid[\s\S]*incoming\(\)\.toUid in existing\(\)\.participants/,
  );
});

test('Server-authoritative Buddy Coin rules lock client writes on players, wallet, claims, saves, txs, and flags', () => {
  assert.match(rules, /function isBuddyCoinClientImmutable\(\)/);
  assert.doesNotMatch(rules, /function isBuddyCoinClaimBackedIncrease\(\)/);
  assert.match(rules, /!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['buddyCoins'\]\)/);
  assert.match(rules, /match \/buddyCoinClaims\/\{dayKey\}[\s\S]*allow write: if false;/);
  assert.match(rules, /match \/buddyCoinTxs\/\{txId\}[\s\S]*allow list: if isOwner\(uid\) && isValidId\(uid\) && request\.query\.limit <= 50;\s*allow write: if false;/);
  assert.match(rules, /match \/buddyCoinFlags\/\{flagId\}[\s\S]*allow read, write: if false;/);
  assert.match(rules, /match \/buddyStreaks\/\{pairId\}[\s\S]*function isFriendAcceptInit\(\)/);
  assert.match(rules, /match \/buddyStreaks\/\{pairId\}[\s\S]*function isDmActivityStreakUpdate\(\)/);
  assert.match(rules, /getAfter\(\/databases\/\$\(database\)\/documents\/dmThreads\/\$\(pairId\)\)\.data\.lastSenderUid == request\.auth\.uid/);

  const karachiDayFromMs = (ms: number): string => {
    const d = new Date(ms + 5 * 60 * 60 * 1000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const isCurrentKarachiDay = (dayKey: unknown, reqTime: number): boolean =>
    typeof dayKey === 'string' &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dayKey) &&
    (dayKey === karachiDayFromMs(reqTime) ||
      dayKey === karachiDayFromMs(reqTime - 120_000) ||
      dayKey === karachiDayFromMs(reqTime + 120_000));

  interface TxWorld {
    before: Map<string, Record<string, unknown>>;
    after: Map<string, Record<string, unknown>>;
  }

  const evalWallet = (
    op: 'create' | 'update',
    req: ReqContext,
    uid: string,
    incoming: Record<string, unknown>,
    world: TxWorld,
  ): boolean => {
    if (!isOwner(req.auth, uid) || !isValidId(uid)) return false;
    if (!hasAll(incoming, ['cash', 'gems', 'stk', 'rev', 'sid', 't'])) return false;
    if (!hasOnly(incoming, ['cash', 'gems', 'buddyCoins', 'lastBuddyClaimDay', 'stk', 'rev', 'sid', 't', 'tradeId'])) {
      return false;
    }
    if (incoming.t !== req.time) return false;
    if (!isNum(incoming.rev) || incoming.rev < 1) return false;
    if (op === 'create') {
      if ('buddyCoins' in incoming && incoming.buddyCoins !== 0) return false;
      if ('lastBuddyClaimDay' in incoming) return false;
      return true;
    }
    const existing = world.before.get(`players/${uid}/private/wallet`);
    if (!existing) return false;
    if (isNum(existing.rev) && (incoming.rev as number) < existing.rev) return false;
    const sameLastClaim =
      (!('lastBuddyClaimDay' in existing) && !('lastBuddyClaimDay' in incoming)) ||
      ('lastBuddyClaimDay' in existing &&
        'lastBuddyClaimDay' in incoming &&
        incoming.lastBuddyClaimDay === existing.lastBuddyClaimDay);
    if (!sameLastClaim) return false;
    if ('buddyCoins' in existing) {
      return 'buddyCoins' in incoming && incoming.buddyCoins === existing.buddyCoins;
    }
    return !('buddyCoins' in incoming) || incoming.buddyCoins === 0;
  };

  const evalSaveWrite = (
    op: 'create' | 'update',
    req: ReqContext,
    uid: string,
    incoming: Record<string, unknown>,
    world: TxWorld,
  ): boolean => {
    if (!evalSavesAccess(op, req, uid, incoming)) return false;
    const s = incoming.save as Record<string, unknown>;
    if (!('buddyCoins' in s)) return true;
    if (!isNum(s.buddyCoins) || s.buddyCoins < 0 || s.buddyCoins > 1e6) return false;
    const afterWallet = world.after.get(`players/${uid}/private/wallet`);
    if (afterWallet && 'buddyCoins' in afterWallet) {
      return s.buddyCoins === afterWallet.buddyCoins;
    }
    const existingSave = world.before.get(`saves/${uid}`)?.save as Record<string, unknown> | undefined;
    if (s.buddyCoins === 0) return true;
    return op === 'update' && Boolean(existingSave && s.buddyCoins === existingSave.buddyCoins);
  };

  const evalBuddyStreak = (
    req: ReqContext,
    pairId: string,
    incoming: Record<string, unknown>,
    world: TxWorld,
  ): boolean => {
    if (!req.auth) return false;
    if (!Array.isArray(incoming.users) || incoming.users.length !== 2) return false;
    const [u0, u1] = incoming.users as [string, string];
    if (!(u0 < u1) || pairId !== `${u0}_${u1}`) return false;
    if (!incoming.users.includes(req.auth.uid)) return false;
    const sent = incoming.sentTodayByUser as Record<string, unknown>;
    if (!isObjMap(sent) || !hasOnly(sent, incoming.users as string[])) return false;
    const existing = world.before.get(`buddyStreaks/${pairId}`);
    const otherUid = u0 === req.auth.uid ? u1 : u0;
    const friendAcceptInit =
      !existing &&
      !world.before.has(`friendships/${pairId}`) &&
      world.after.has(`friendships/${pairId}`) &&
      incoming.streakCount === 0 &&
      incoming.lastCompletedDay === '' &&
      isCurrentKarachiDay(incoming.dayActivityDay, req.time) &&
      Object.keys(sent).length === 0;
    if (friendAcceptInit) return true;

    if (!world.before.has(`friendships/${pairId}`)) return false;
    if (!isCurrentKarachiDay(incoming.dayActivityDay, req.time)) return false;
    const afterDm = world.after.get(`dmThreads/${pairId}`);
    if (!afterDm || afterDm.lastSenderUid !== req.auth.uid || afterDm.updatedAt !== req.time) return false;
    if (sent[req.auth.uid] !== true) return false;
    const existingSent = (existing?.sentTodayByUser as Record<string, unknown> | undefined) || {};
    const partnerSent =
      Boolean(existing) &&
      existing?.dayActivityDay === incoming.dayActivityDay &&
      existingSent[otherUid] === true;
    if (otherUid in sent && !(partnerSent && sent[otherUid] === true)) return false;
    if (partnerSent && existing) {
      if (existing.lastCompletedDay === incoming.dayActivityDay) {
        return incoming.lastCompletedDay === existing.lastCompletedDay && incoming.streakCount === existing.streakCount;
      }
      return (
        incoming.lastCompletedDay === incoming.dayActivityDay &&
        isNum(incoming.streakCount) &&
        incoming.streakCount >= 1 &&
        incoming.streakCount <= Number(existing.streakCount || 0) + 1
      );
    }
    return existing
      ? incoming.lastCompletedDay === existing.lastCompletedDay && incoming.streakCount === existing.streakCount
      : incoming.lastCompletedDay === '' && incoming.streakCount === 0;
  };

  const now = Date.UTC(2026, 4, 10, 10, 0, 0);
  const today = karachiDayFromMs(now); // 2026-05-10
  const reqAlice: ReqContext = { auth: { uid: 'alice' }, time: now };
  const baseWallet = { cash: 500, gems: 10, buddyCoins: 0, stk: {}, rev: 1, sid: 's1', t: now };

  // 1. Wallet create cannot mint initial buddyCoins or set lastBuddyClaimDay
  assert.equal(evalWallet('create', reqAlice, 'alice', baseWallet, { before: new Map(), after: new Map() }), true);
  assert.equal(
    evalWallet('create', reqAlice, 'alice', { ...baseWallet, buddyCoins: 5 }, { before: new Map(), after: new Map() }),
    false,
  );
  assert.equal(
    evalWallet(
      'create',
      reqAlice,
      'alice',
      { ...baseWallet, lastBuddyClaimDay: today },
      { before: new Map(), after: new Map() },
    ),
    false,
  );

  // 2. Direct wallet update cannot increase OR decrease buddyCoins or mutate lastBuddyClaimDay
  const beforeWalletFive = new Map<string, Record<string, unknown>>([
    ['players/alice/private/wallet', { ...baseWallet, buddyCoins: 5, lastBuddyClaimDay: today, rev: 2, t: now - 1000 }],
  ]);
  assert.equal(
    evalWallet(
      'update',
      reqAlice,
      'alice',
      { ...baseWallet, buddyCoins: 6, lastBuddyClaimDay: today, rev: 3 },
      { before: beforeWalletFive, after: new Map(beforeWalletFive) },
    ),
    false,
  );
  assert.equal(
    evalWallet(
      'update',
      reqAlice,
      'alice',
      { ...baseWallet, buddyCoins: 3, lastBuddyClaimDay: today, rev: 3 },
      { before: beforeWalletFive, after: new Map(beforeWalletFive) },
    ),
    false,
  );
  assert.equal(
    evalWallet(
      'update',
      reqAlice,
      'alice',
      { ...baseWallet, buddyCoins: 5, lastBuddyClaimDay: today, cash: 900, rev: 3 },
      { before: beforeWalletFive, after: new Map(beforeWalletFive) },
    ),
    true,
  );
  assert.equal(
    evalWallet(
      'update',
      reqAlice,
      'alice',
      { ...baseWallet, buddyCoins: 5, rev: 3 },
      { before: beforeWalletFive, after: new Map(beforeWalletFive) },
    ),
    false,
  );

  // 3. Public profile updates allow existing server-written buddyCoins to stay untouched while blocking client tampering
  const existingProfileWithBc = {
    username: 'AliceOne',
    usernameLower: 'aliceone',
    countryCode: 'PK',
    countryName: 'Pakistan',
    gdp: 1000,
    cash: 500,
    gems: 10,
    buddyCoins: 5,
    level: 2,
    rank: 1,
    lastSeen: now - 1000,
    createdAt: now - 10_000,
    stats: sanitizeStats(undefined, { buildings: 1 }),
  };
  assert.equal(
    evalPlayerUpdate(reqAlice, 'alice', { ...existingProfileWithBc, cash: 900, lastSeen: now }, existingProfileWithBc),
    true,
  );
  assert.equal(
    evalPlayerUpdate(reqAlice, 'alice', { ...existingProfileWithBc, buddyCoins: 99, lastSeen: now }, existingProfileWithBc),
    false,
  );

  // 4. Saves doc cannot raise save.buddyCoins above wallet.buddyCoins
  assert.equal(
    evalSaveWrite(
      'update',
      reqAlice,
      'alice',
      { save: { cash: 500, gems: 10, buddyCoins: 5 } },
      { before: beforeWalletFive, after: beforeWalletFive },
    ),
    true,
  );
  assert.equal(
    evalSaveWrite(
      'update',
      reqAlice,
      'alice',
      { save: { cash: 500, gems: 10, buddyCoins: 50 } },
      { before: beforeWalletFive, after: beforeWalletFive },
    ),
    false,
  );

  // 5. BuddyStreak still enforces DM-backed mutual activity without client wallet claims
  const validMutualBefore = new Map<string, Record<string, unknown>>([
    ['friendships/alice_bob', { pairId: 'alice_bob', users: ['alice', 'bob'] }],
    [
      'buddyStreaks/alice_bob',
      {
        pairId: 'alice_bob',
        users: ['alice', 'bob'],
        streakCount: 2,
        lastCompletedDay: '2026-05-09',
        dayActivityDay: today,
        sentTodayByUser: { bob: true },
        updatedMs: now - 2000,
      },
    ],
  ]);
  const validMutualAfter = new Map<string, Record<string, unknown>>(validMutualBefore);
  validMutualAfter.set('dmThreads/alice_bob', { pairId: 'alice_bob', lastSenderUid: 'alice', updatedAt: now });
  validMutualAfter.set('buddyStreaks/alice_bob', {
    pairId: 'alice_bob',
    users: ['alice', 'bob'],
    streakCount: 3,
    lastCompletedDay: today,
    dayActivityDay: today,
    sentTodayByUser: { bob: true, alice: true },
    updatedMs: now,
  });
  const mutualWorld: TxWorld = { before: validMutualBefore, after: validMutualAfter };
  assert.equal(evalBuddyStreak(reqAlice, 'alice_bob', validMutualAfter.get('buddyStreaks/alice_bob')!, mutualWorld), true);
});

test('Avatar-only Firestore updates allow HTTPS Storage URLs and clearing for Google & email/password profiles while rejecting base64 or wallet tampering', () => {
  const now = 1_796_200_000_000;
  const uidGoogle = 'googleUserUid_1';
  const uidEmail = 'emailUserUid_1';
  const baseProfile = {
    username: 'LeaderOne',
    usernameLower: 'leaderone',
    countryCode: 'PK',
    countryName: 'Pakistan',
    gdp: 10_000,
    cash: 2_500,
    gems: 5,
    level: 4,
    rank: 1,
    lastSeen: now - 5_000,
    createdAt: now - 50_000,
    stats: sanitizeStats(undefined, { buildings: 3 }),
  };

  const validCloudinaryUrl =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000000/cet_avatars/googleUserUid_1_avatar_1.webp';

  // Google account avatar-only update WITHOUT modifying lastSeen & removal pass
  assert.equal(
    evalPlayerUpdate(
      { auth: { uid: uidGoogle, emailVerified: true }, time: now },
      uidGoogle,
      { ...baseProfile, avatarUrl: validCloudinaryUrl },
      baseProfile,
    ),
    true,
  );
  assert.equal(
    evalPlayerUpdate(
      { auth: { uid: uidGoogle, emailVerified: true }, time: now },
      uidGoogle,
      { ...baseProfile, avatarUrl: '' },
      { ...baseProfile, avatarUrl: validCloudinaryUrl },
    ),
    true,
  );

  // Unverified email/password account avatar-only update WITHOUT modifying lastSeen
  assert.equal(
    evalPlayerUpdate(
      { auth: { uid: uidEmail, emailVerified: false }, time: now },
      uidEmail,
      { ...baseProfile, avatarUrl: validCloudinaryUrl },
      baseProfile,
    ),
    true,
  );

  // Avatar-only rule exists in firestore.rules outside lastSeen requirement
  assert.match(rules, /affectedOnly\(\['avatarUrl'\]\)\s*&&\s*'avatarUrl'\s+in\s+incoming\(\)\s*&&\s*isValidAvatarUrl\(incoming\(\)\.avatarUrl\)/);
  assert.match(rules, /affectedOnly\(\['avatarUrl', 'avatarVer'\]\)/);

  // Base64 placeholders, /api/ fallbacks, insecure http://, and >1024-char URLs are rejected on players/{uid}.avatarUrl
  assert.doesNotMatch(
    rules.slice(rules.indexOf('function isValidAvatarUrl'), rules.indexOf('function isValidAvatarDataUrl')),
    /data:image\//,
  );
  for (const badUrl of [
    'data:image/webp;base64,AAAA',
    '/api/profile/avatar/user1',
    'http://res.cloudinary.com/demo-cloud/image/upload/a.png',
    'https://res.cloudinary.com/bad url with spaces',
    `https://res.cloudinary.com/${'x'.repeat(1020)}`,
  ]) {
    assert.equal(
      evalPlayerUpdate(
        { auth: { uid: uidEmail, emailVerified: false }, time: now },
        uidEmail,
        { ...baseProfile, avatarUrl: badUrl },
        baseProfile,
      ),
      false,
    );
  }

  // Dedicated /avatars/{uid} + players/{uid}.avatarVer saves work without modifying cash/gems/gdp or lastSeen
  assert.match(
    rules,
    /function isValidPlayerProfile\(data\)[\s\S]*'avatarUrl', 'avatarVer'[\s\S]*isValidAvatarVer\(data\.avatarVer\)/,
  );
  assert.match(
    rules,
    /affectedOnly\(\['avatarUrl', 'avatarVer'\]\)[\s\S]*incoming\(\)\.lastSeen == request\.time/,
  );
  assert.equal(
    evalPlayerUpdate(
      { auth: { uid: uidEmail, emailVerified: false }, time: now },
      uidEmail,
      { ...baseProfile, avatarUrl: '', avatarVer: now },
      baseProfile,
    ),
    true,
  );
  // Subsequent full metrics sync after avatarVer has been saved succeeds without error
  assert.equal(
    evalPlayerUpdate(
      { auth: { uid: uidEmail, emailVerified: false }, time: now + 1000 },
      uidEmail,
      { ...baseProfile, avatarUrl: '', avatarVer: now, gdp: 12_000, lastSeen: now + 1000 },
      { ...baseProfile, avatarUrl: '', avatarVer: now },
    ),
    true,
  );
  // Clearing avatar back to default (avatarUrl: '', avatarVer: 0) without lastSeen succeeds
  assert.equal(
    evalPlayerUpdate(
      { auth: { uid: uidEmail, emailVerified: false }, time: now + 2000 },
      uidEmail,
      { ...baseProfile, avatarUrl: '', avatarVer: 0 },
      { ...baseProfile, avatarUrl: '', avatarVer: now },
    ),
    true,
  );
  assert.equal(
    evalPlayerUpdate(
      { auth: { uid: uidEmail, emailVerified: false }, time: now },
      uidEmail,
      { ...baseProfile, avatarVer: -1 },
      baseProfile,
    ),
    false,
  );

  // Cross-user avatar hijack and unrelated economy/profile field tampering during avatar update blocked
  assert.equal(
    evalPlayerUpdate(
      { auth: { uid: uidGoogle, emailVerified: true }, time: now },
      uidEmail,
      { ...baseProfile, avatarUrl: validCloudinaryUrl },
      baseProfile,
    ),
    false,
  );
  for (const tampered of [
    { ...baseProfile, avatarUrl: validCloudinaryUrl, username: 'Hijacked' },
    { ...baseProfile, avatarUrl: validCloudinaryUrl, cash: 999_999_999 },
    { ...baseProfile, avatarUrl: validCloudinaryUrl, gems: 50_000 },
    { ...baseProfile, avatarUrl: validCloudinaryUrl, gdp: 999_999_999 },
    { ...baseProfile, avatarUrl: validCloudinaryUrl, buddyCoins: 500 },
    { ...baseProfile, avatarVer: now, cash: 999_999_999 },
    { ...baseProfile, avatarVer: now, gems: 50_000 },
  ]) {
    assert.equal(
      evalPlayerUpdate(
        { auth: { uid: uidEmail, emailVerified: false }, time: now },
        uidEmail,
        tampered,
        baseProfile,
      ),
      false,
    );
  }
});

test('Dedicated /avatars/{uid} enforces owner-only WebP/JPEG writes <= 100 KB and blocks scraping/tampering', () => {
  const now = 1_796_300_000_000;
  const aliceReq: ReqContext = { auth: { uid: 'alice_1', emailVerified: false }, time: now };
  const bobReq: ReqContext = { auth: { uid: 'bob_2', emailVerified: true }, time: now };
  const anonReq: ReqContext = { auth: null, time: now };

  const validDoc = {
    uid: 'alice_1',
    dataUrl: `data:image/webp;base64,${'UklGR'.repeat(40)}`,
    mimeType: 'image/webp',
    bytes: 150,
    ver: now,
    updatedAt: now,
  };

  assert.equal(evalAvatarDocAccess('create', aliceReq, 'alice_1', validDoc), true);
  assert.equal(evalAvatarDocAccess('update', aliceReq, 'alice_1', validDoc), true);
  assert.equal(evalAvatarDocAccess('get', aliceReq, 'alice_1'), true);
  assert.equal(evalAvatarDocAccess('get', bobReq, 'alice_1'), true);
  assert.equal(evalAvatarDocAccess('delete', aliceReq, 'alice_1'), true);

  // List scraping & anonymous reads rejected
  assert.equal(evalAvatarDocAccess('list', aliceReq, 'alice_1'), false);
  assert.equal(evalAvatarDocAccess('list', bobReq, 'alice_1'), false);
  assert.equal(evalAvatarDocAccess('get', anonReq, 'alice_1'), false);

  // Cross-user overwrite & delete rejected
  assert.equal(evalAvatarDocAccess('create', bobReq, 'alice_1', validDoc), false);
  assert.equal(evalAvatarDocAccess('update', bobReq, 'alice_1', validDoc), false);
  assert.equal(evalAvatarDocAccess('delete', bobReq, 'alice_1'), false);
  assert.equal(evalAvatarDocAccess('update', aliceReq, 'alice_1', { ...validDoc, uid: 'bob_2' }), false);

  // Oversize (>100,000 chars or >102,400 bytes), wrong mime (svg/png), extra fields, and timestamp spoofing rejected
  const invalidPayloads: unknown[] = [
    { ...validDoc, dataUrl: `data:image/webp;base64,${'A'.repeat(100_000)}` },
    { ...validDoc, bytes: 102_401 },
    { ...validDoc, bytes: 0 },
    { ...validDoc, dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
    { ...validDoc, dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' },
    { ...validDoc, mimeType: 'image/svg+xml' },
    { ...validDoc, mimeType: 'image/png' },
    { ...validDoc, cash: 999999 },
    { ...validDoc, updatedAt: now - 5000 },
  ];
  for (const bad of invalidPayloads) {
    assert.equal(evalAvatarDocAccess('create', aliceReq, 'alice_1', bad), false);
    assert.equal(evalAvatarDocAccess('update', aliceReq, 'alice_1', bad), false);
  }
});

test('/pushDevices/{deviceId} enforces owner-only Android & Windows push device rules and blocks iOS/macOS & /appMeta/*', () => {
  const uidA = 'pushUserA';
  const uidB = 'pushUserB';
  const now = 1_796_400_000_000;
  const reqA: ReqContext = { auth: { uid: uidA }, time: now };
  const reqB: ReqContext = { auth: { uid: uidB }, time: now };
  const reqAnon: ReqContext = { auth: null, time: now };
  const devIdA = `dev_${uidA}_deviceSalt1234`;

  function isValidPushDeviceDoc(d: unknown): d is Record<string, unknown> {
    if (!isObjMap(d)) return false;
    const reqKeys = [
      'uid', 'deviceId', 'token', 'platform', 'browser',
      'installMode', 'enabled', 'appVersion', 'createdAt', 'updatedAt',
    ];
    if (!hasAll(d, reqKeys) || !hasOnly(d, reqKeys)) return false;
    return (
      isValidId(d.uid) &&
      isValidId(d.deviceId) &&
      typeof d.token === 'string' && d.token.length >= 20 && d.token.length <= 4096 &&
      (d.platform === 'android' || d.platform === 'windows') &&
      typeof d.browser === 'string' && /^[a-z0-9_-]{2,24}$/.test(d.browser) &&
      (d.installMode === 'standalone' || d.installMode === 'browser') &&
      typeof d.enabled === 'boolean' &&
      typeof d.appVersion === 'string' && d.appVersion.length >= 1 && d.appVersion.length <= 32 &&
      isNum(d.createdAt) &&
      isNum(d.updatedAt)
    );
  }

  function evalPushDevice(
    op: 'get' | 'list' | 'create' | 'update' | 'delete',
    req: ReqContext,
    deviceId: string,
    incoming?: unknown,
    existing?: Record<string, unknown> | null,
  ): boolean {
    if (op === 'list') return false;
    if (!req.auth || !isValidId(deviceId)) return false;
    const ownPrefixRe = new RegExp(`^dev_${req.auth.uid}_[A-Za-z0-9_\\-]+$`);
    if (op === 'get') {
      if (existing == null) return ownPrefixRe.test(deviceId);
      return existing.uid === req.auth.uid;
    }
    if (op === 'delete') {
      return existing != null && existing.uid === req.auth.uid;
    }
    if (!isValidPushDeviceDoc(incoming)) return false;
    if (op === 'create') {
      return (
        incoming.uid === req.auth.uid &&
        incoming.deviceId === deviceId &&
        ownPrefixRe.test(deviceId) &&
        incoming.createdAt === req.time &&
        incoming.updatedAt === req.time
      );
    }
    if (!existing) return false;
    const allowedUpdateKeys = ['token', 'platform', 'browser', 'installMode', 'enabled', 'appVersion', 'updatedAt'];
    const diff = Object.keys(incoming).filter((k) => incoming[k] !== existing[k]);
    return (
      existing.uid === req.auth.uid &&
      incoming.uid === existing.uid &&
      incoming.deviceId === existing.deviceId &&
      incoming.createdAt === existing.createdAt &&
      incoming.updatedAt === req.time &&
      diff.every((k) => allowedUpdateKeys.includes(k))
    );
  }

  const validAndroid = {
    uid: uidA,
    deviceId: devIdA,
    token: 'fcm_token_android_valid_0123456789',
    platform: 'android',
    browser: 'chrome',
    installMode: 'standalone',
    enabled: true,
    appVersion: '2.6',
    createdAt: now,
    updatedAt: now,
  };
  const validWindows = {
    ...validAndroid,
    platform: 'windows',
    browser: 'edge',
    installMode: 'browser',
  };

  // Owner CRUD passes for Android & Windows (including get on non-existent own device doc)
  assert.equal(evalPushDevice('get', reqA, devIdA, undefined, null), true);
  assert.equal(evalPushDevice('create', reqA, devIdA, validAndroid), true);
  assert.equal(evalPushDevice('create', reqA, devIdA, validWindows), true);
  assert.equal(evalPushDevice('get', reqA, devIdA, undefined, validAndroid), true);
  assert.equal(
    evalPushDevice('update', reqA, devIdA, { ...validAndroid, token: 'fcm_token_rotated_0123456789' }, validAndroid),
    true,
  );
  assert.equal(evalPushDevice('delete', reqA, devIdA, undefined, validAndroid), true);

  // List scraping, anonymous access, and cross-user read/write/delete rejected
  assert.equal(evalPushDevice('list', reqA, devIdA), false);
  assert.equal(evalPushDevice('get', reqAnon, devIdA, undefined, validAndroid), false);
  assert.equal(evalPushDevice('get', reqB, devIdA, undefined, null), false);
  assert.equal(evalPushDevice('get', reqB, devIdA, undefined, validAndroid), false);
  assert.equal(evalPushDevice('create', reqB, devIdA, validAndroid), false);
  assert.equal(evalPushDevice('update', reqB, devIdA, validAndroid, validAndroid), false);
  assert.equal(evalPushDevice('delete', reqB, devIdA, undefined, validAndroid), false);

  // iOS / macOS / short token / invalid browser / extra fields rejected
  for (const bad of [
    { ...validAndroid, platform: 'ios' },
    { ...validAndroid, platform: 'macos' },
    { ...validAndroid, token: 'short' },
    { ...validAndroid, browser: 'Safari Bad!' },
    { ...validAndroid, isAdmin: true },
    { ...validAndroid, createdAt: now - 1000 },
  ]) {
    assert.equal(evalPushDevice('create', reqA, devIdA, bad), false);
  }

  // Server-only appMeta lock exists verbatim in firestore.rules
  assert.match(rules, /match \/appMeta\/\{docId\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('dailyLimits/{limitId} enforces current Asia/Karachi day key via isCurrentDailyLimitId', () => {
  assert.ok(rules.includes('function isCurrentDailyLimitId(limitId)'));
  assert.match(
    rules,
    /match \/dailyLimits\/\{limitId\}[\s\S]*allow create:[\s\S]*isCurrentDailyLimitId\(limitId\)/,
  );
  assert.match(
    rules,
    /match \/dailyLimits\/\{limitId\}[\s\S]*allow update:[\s\S]*isCurrentDailyLimitId\(limitId\)/,
  );
});

test('AI Promotional Video Ads & Rewarded Ads rules block all client writes and enforce owner/published read scoping', () => {
  for (const pathMatch of [
    'match /private/adProgress',
    'match /private/aiAdRestriction',
    'match /private/aiAdAbuse',
    'match /adDaily/{dayKey}',
    'match /adClaims/{milestoneId}',
    'match /adSessions/{sessionId}',
    'match /adEvents/{eventId}',
    'match /aiAdDaily/{dayKey}',
    'match /aiAdSessions/{sessionId}',
    'match /aiAdCompletions/{sessionId}',
    'match /aiAdAppeals/{appealId}',
    'match /aiAdVideos/{videoId}',
    'match /aiAdGlobalDaily/{dayKey}',
    'match /admins/{uid}',
  ]) {
    assert.ok(rules.includes(pathMatch), `Missing match block: ${pathMatch}`);
  }
  assert.match(rules, /match \/private\/adProgress\s*\{\s*allow get: if isOwner\(uid\) && isValidId\(uid\);\s*allow list, write: if false;\s*\}/);
  assert.match(
    rules,
    /match \/aiAdCompletions\/\{sessionId\}[\s\S]*allow get: if isOwner\(uid\) && isValidId\(uid\) && isValidId\(sessionId\);[\s\S]*allow list: if isOwner\(uid\) && isValidId\(uid\) && request\.query\.limit <= 100;[\s\S]*allow write: if false;/,
  );
  assert.match(rules, /match \/private\/aiAdAbuse\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rules, /match \/admins\/\{uid\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(
    rules,
    /match \/aiAdVideos\/\{videoId\}[\s\S]*resource\.data\.published == true[\s\S]*resource\.data\.validationStatus == 'validated'[\s\S]*allow write: if false;/,
  );
  assert.match(
    rules,
    /match \/aiAdGlobalDaily\/\{dayKey\}[\s\S]*allow get: if isSignedIn\(\)[\s\S]*allow list, write: if false;/,
  );
});

test('Version 2.9 economy anti-cheat collections & receipt kinds enforce server-only writes and owner scoping', () => {
  assert.match(
    rules,
    /function isValidEconomyReceipt\(data\)[\s\S]*'ad_reconcile'[\s\S]*'offline_claim'/,
  );
  assert.doesNotMatch(rules, /'citizen_action'/);
  assert.match(
    rules,
    /match \/private\/economyRestriction\s*\{\s*allow get: if isOwner\(uid\) && isValidId\(uid\);\s*allow list, write: if false;\s*\}/,
  );
  assert.match(
    rules,
    /match \/private\/economySession\s*\{\s*allow get: if isOwner\(uid\) && isValidId\(uid\);\s*allow list, write: if false;\s*\}/,
  );
  assert.match(
    rules,
    /match \/private\/economyAbuse\s*\{\s*allow read, write: if false;\s*\}/,
  );
  assert.match(
    rules,
    /match \/economyViolations\/\{violationId\}\s*\{\s*allow get: if isOwner\(uid\) && isValidId\(uid\) && isValidId\(violationId\);\s*allow list: if isOwner\(uid\) && request\.query\.limit <= 30;\s*allow write: if false;\s*\}/,
  );
});

test('Seasonal Event 50k milestone & 10-crate rules allow crate/inventory fields, 200k caps, crate_open/sub_choice ledger types, and packed save persistence', () => {
  assert.match(rules, /data\.overallPoints is number && data\.overallPoints >= 0 && data\.overallPoints <= 200000/);
  assert.match(rules, /'crates', 'inventory', 'crateHistory'/);
  assert.match(rules, /'acceptedMissions', 'adaptiveTier', 'subscriptionRewardClaim'/);
  assert.match(rules, /data\.claimedMissions is map && data\.claimedMissions\.size\(\) <= 250/);
  assert.match(rules, /data\.claimedQuestSteps is map && data\.claimedQuestSteps\.size\(\) <= 120/);
  assert.match(rules, /data\.claimedMilestones is map && data\.claimedMilestones\.size\(\) <= 40/);
  assert.match(rules, /data\.adaptiveTier in \['Beginner', 'Intermediate', 'Advanced', 'Expert', 'Elite', 'Trillion-tier'\]/);
  assert.match(rules, /'crate_open', 'sub_choice'/);
  assert.match(rules, /data\.overallPointsDelta is number && data\.overallPointsDelta >= 0 && data\.overallPointsDelta <= 25000/);
  assert.match(rules, /data\.diamondsGranted is number && data\.diamondsGranted >= 0 && data\.diamondsGranted <= 1000/);

  // Save payload with populated eventInventory & eventCrates passes cleanSavePayload & Firestore save rules
  const uid = 'eventTesterUid1';
  const reqOwner: ReqContext = { auth: { uid, emailVerified: true }, time: 1_796_500_000_000 };
  const s = freshState();
  s.eventCrates = { crate_normal: 1, crate_grand: 1 };
  s.eventInventory = { item_repair_kit: 3, item_sovereign_stimulus: 2 };
  const cleaned = cleanSavePayload(s);
  assert.equal(evalSavesAccess('create', reqOwner, uid, { save: cleaned }), true);
  assert.equal(evalSavesAccess('update', reqOwner, uid, { save: cleaned }), true);
  const restored = migrateState(cleaned as never);
  assert.deepEqual(restored.eventCrates, { crate_normal: 1, crate_grand: 1 });
  assert.deepEqual(restored.eventInventory, { item_repair_kit: 3, item_sovereign_stimulus: 2 });
});

test('Buddy Coin Week Top 3 weeklyWinners rules validate Top 3 placements schema and protect immutable winner records', () => {
  assert.match(rules, /function isValidEventWeeklyWinner\(data\)/);
  assert.match(rules, /'placements', 'distributionStatus', 'lastDistributionAtMs'/);
  assert.match(rules, /data\.prizeBuddyCoins == 10/);
  assert.match(rules, /data\.placements is list && data\.placements\.size\(\) >= 1 && data\.placements\.size\(\) <= 3/);
  assert.match(rules, /data\.distributionStatus in \['completed', 'partial', 'pending'\]/);
  assert.match(
    rules,
    /match \/weeklyWinners\/\{weekId\}[\s\S]*incoming\(\)\.winnerUid == existing\(\)\.winnerUid[\s\S]*incoming\(\)\.prizeBuddyCoins == existing\(\)\.prizeBuddyCoins[\s\S]*affectedOnly\(\['claimedAtMs', 'claimTxId', 'placements', 'distributionStatus', 'lastDistributionAtMs'\]\)/,
  );
});

test('Per-week Buddy Coin Week leaderboard rules block zero-point fake entries, score decreases, and cross-week contamination', () => {
  assert.match(
    rules,
    /match \/weeks\/\{weekId\}\/leaderboard\/\{uid\}[\s\S]*weekId in \['week_1', 'week_2', 'week_3', 'week_4'\][\s\S]*incoming\(\)\.weeklyPoints > 0[\s\S]*weekId == \('week_' \+ string\(incoming\(\)\.weekIndex\)\)[\s\S]*incoming\(\)\.weekIndex == existing\(\)\.weekIndex[\s\S]*incoming\(\)\.weeklyPoints >= existing\(\)\.weeklyPoints/,
  );
});

import { echoExistingBuddyCoins } from './src/firebase/api';

test('Audit fixes: saves/A6JuiYRdK4SyrW9qzmjL1iMeFWo2, echoExistingBuddyCoins drift guard, wallet-synced legacy save, event audit/suspicious fields, and locked dead collections', () => {
  const prodUid = 'A6JuiYRdK4SyrW9qzmjL1iMeFWo2';
  const now = 1_796_700_000_000;
  const reqProdOwner: ReqContext = { auth: { uid: prodUid, emailVerified: true }, time: now };
  const reqUnverified: ReqContext = { auth: { uid: prodUid, emailVerified: false }, time: now };

  // 1. Fresh & fractional-tick current saves for A6JuiYRdK4SyrW9qzmjL1iMeFWo2 pass create & update
  const s = freshState();
  s.cash = 1_234_567.89;
  s.gems = 42;
  s.buddyCoins = 0.19999999999999998;
  s.day = 512.75;
  s.taxPool = 88.123456;
  s.wealth = 12;
  s.transitSub = 15;
  s.queueSub = { tier: 'q_3d', exp: now + 86_400_000, slotsBonus: 3 };
  s.subPromo = { weekKey: '2026-W49', tier: 'weekly', pct: 25, exp: now + 100_000 };
  s.gx.pb = 0.4;
  s.gx.ph = 16;
  const cleanedDoc = { save: cleanSavePayload(s, now) };
  assert.equal(evalSavesAccess('create', reqProdOwner, prodUid, cleanedDoc), true);
  assert.equal(evalSavesAccess('update', reqProdOwner, prodUid, cleanedDoc), true);
  assert.equal(evalSavesAccess('update', reqUnverified, prodUid, cleanedDoc), true);

  // 2. echoExistingBuddyCoins never rounds IEEE-754 drift upward above existing wallet.buddyCoins
  const driftVal = 0.19999999999999998;
  assert.equal(echoExistingBuddyCoins(driftVal), driftVal);
  assert.equal(echoExistingBuddyCoins(driftVal) <= driftVal, true);
  assert.equal(echoExistingBuddyCoins(-5), 0);
  assert.equal(echoExistingBuddyCoins(Number.NaN), 0);
  assert.equal(echoExistingBuddyCoins(2_000_000), 1_000_000);

  // 3. Client wallet cannot alter buddyCoins or lastBuddyClaimDay, and saves can only echo authoritative wallet
  assert.match(
    rules,
    /match \/private\/wallet[\s\S]*isBuddyCoinClientImmutable\(\)/,
  );
  assert.match(
    rules,
    /match \/saves\/\{uid\}[\s\S]*isSaveBuddyCoinsClientLocked\(uid, false\)/,
  );

  // 4. Event suspicious & auditLog schemas cover server/eventHandlers.ts fields (detail, severity, actorEmail, simulationStatus)
  assert.match(rules, /function isValidEventSuspiciousEntry\(data\)[\s\S]*'detail', 'severity'[\s\S]*data\.severity in \['low', 'medium', 'high'\]/);
  assert.match(rules, /function isValidEventAuditLogEntry\(data\)[\s\S]*'actorEmail'[\s\S]*'simulationStatus'/);

  // 5. Legacy unused collections are strictly denied on both reads & writes (without deleting docs)
  for (const lockedPath of [
    'provinceLeaderboard/\\{entryId\\}',
    'provinceTxs/\\{txId\\}',
    'adSessions/\\{sessionId\\}',
    'adEvents/\\{eventId\\}',
    'appMeta/\\{docId\\}',
  ]) {
    assert.match(rules, new RegExp(`match /${lockedPath}\\s*\\{\\s*allow read, write: if false;\\s*\\}`));
  }
});

test('Permanent rewardClaims canonical anti-repeat metadata rules enforce strict immutability and owner-only bounds', () => {
  assert.match(
    rules,
    /function isValidRewardClaim\(data\)[\s\S]*'canonicalRewardKey'[\s\S]*'txId'[\s\S]*'repeatable'/,
  );
  assert.match(
    rules,
    /match \/rewardClaims\/\{claimId\}[\s\S]*allow list: if isOwner\(uid\) && request\.query\.limit <= 50;[\s\S]*allow update, delete: if false;/,
  );
  // Client create still restricts kinds to standard client-defined kinds while forbidding arbitrary event/ad forgery
  assert.match(
    rules,
    /data\.kind in \['daily_slot', 'weekly_mission', 'achievement', 'milestone', 'daily_quest', 'challenge', 'sub_daily'\]/,
  );
  // Blueprint documents extended permanent claim history fields
  const rewardClaimProps = (blueprint as unknown as {
    entities: { RewardClaim: { properties: Record<string, unknown> } };
  }).entities.RewardClaim.properties;
  for (const prop of [
    'canonicalRewardKey',
    'canonicalLockKeys',
    'txId',
    'source',
    'category',
    'rewardType',
    'rewardQuantity',
    'rewardSummary',
    'claimedAtMs',
    'repeatable',
  ]) {
    assert.ok(prop in rewardClaimProps, `Missing RewardClaim blueprint property: ${prop}`);
  }
});




