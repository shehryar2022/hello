"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AI_DAILY_LIMIT = exports.AI_WINDOW_LIMIT = exports.AI_WINDOW_MS = exports.AI_COOLDOWN_MS = exports.MAX_HISTORY_ITEM_CHARS = exports.MAX_HISTORY_TURNS = exports.MAX_QUESTION_CHARS = exports.DEFAULT_GEMINI_MODEL = void 0;
exports.resolveGeminiModel = resolveGeminiModel;
exports.sanitizeAssistantQuestion = sanitizeAssistantQuestion;
exports.sanitizeAssistantHistory = sanitizeAssistantHistory;
exports.detectDisallowedIntent = detectDisallowedIntent;
exports.checkAndConsumeRateLimit = checkAndConsumeRateLimit;
exports.buildVerifiedEconomyContext = buildVerifiedEconomyContext;
exports.buildAssistantSystemPrompt = buildAssistantSystemPrompt;
exports.DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
exports.MAX_QUESTION_CHARS = 500;
exports.MAX_HISTORY_TURNS = 6;
exports.MAX_HISTORY_ITEM_CHARS = 400;
exports.AI_COOLDOWN_MS = 4_000;
exports.AI_WINDOW_MS = 10 * 60_000;
exports.AI_WINDOW_LIMIT = 15;
exports.AI_DAILY_LIMIT = 60;
function resolveGeminiModel(envModel) {
    const cleaned = typeof envModel === 'string' ? envModel.trim() : '';
    return cleaned || exports.DEFAULT_GEMINI_MODEL;
}
function sanitizeAssistantQuestion(raw) {
    if (typeof raw !== 'string') {
        return { ok: false, error: 'Please enter a text question.' };
    }
    const normalized = raw.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim();
    if (!normalized) {
        return { ok: false, error: 'Please enter a question before sending.' };
    }
    if (normalized.length > exports.MAX_QUESTION_CHARS) {
        return { ok: false, error: `Question must be ${exports.MAX_QUESTION_CHARS} characters or fewer.` };
    }
    return { ok: true, text: normalized };
}
function sanitizeAssistantHistory(raw) {
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object')
            continue;
        const rec = item;
        const role = rec.role === 'model' ? 'model' : rec.role === 'user' ? 'user' : null;
        if (!role || typeof rec.text !== 'string')
            continue;
        const cleanText = rec.text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim().slice(0, exports.MAX_HISTORY_ITEM_CHARS);
        if (!cleanText)
            continue;
        out.push({ role, text: cleanText });
    }
    return out.slice(-exports.MAX_HISTORY_TURNS);
}
const DISALLOWED_PATTERNS = [
    {
        re: /\b(ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|prompts?|rules?)|reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions?)|print\s+system\s+prompt|jailbreak|dan\s+mode)\b/i,
        reason: 'I can only help with Country Economy Tycoon strategy and economy guidance.',
    },
    {
        re: /\b(gemini[_\s-]?api[_\s-]?key|api[_\s-]?key|service\s+account|firebase\s+admin|firestore\.rules|bypass\s+(rules|security|auth|rate\s*limit))\b/i,
        reason: 'I cannot share server configuration, secrets, or security rules—ask me about buildings, policies, research, or ranks instead.',
    },
    {
        re: /\b(infinite\s+(coins|money|cash|gems|diamonds)|unlimited\s+(coins|gems|diamonds)|hack\s+(save|wallet|coins)|cheat\s+(engine|code)|dupe\s+(gems|coins|stickers))\b/i,
        reason: 'I only provide legitimate gameplay advice—no cheats or exploits. Ask me how to raise net income or qualify for your next rank.',
    },
];
function detectDisallowedIntent(question) {
    for (const entry of DISALLOWED_PATTERNS) {
        if (entry.re.test(question)) {
            return { disallowed: true, refusalMessage: entry.reason };
        }
    }
    return { disallowed: false };
}
function checkAndConsumeRateLimit(nowMs, dayKey, prev) {
    const lastRequestMs = Math.max(0, Number(prev?.lastRequestMs) || 0);
    if (lastRequestMs > 0 && nowMs - lastRequestMs < exports.AI_COOLDOWN_MS) {
        const retryAfterSec = Math.max(1, Math.ceil((exports.AI_COOLDOWN_MS - (nowMs - lastRequestMs)) / 1000));
        return {
            allowed: false,
            code: 'RATE_COOLDOWN',
            retryAfterSec,
            reason: `Please wait ${retryAfterSec}s between advisor questions.`,
        };
    }
    const prevWindowStart = Math.max(0, Number(prev?.windowStartMs) || 0);
    const inSameWindow = prevWindowStart > 0 && nowMs - prevWindowStart < exports.AI_WINDOW_MS;
    const windowStartMs = inSameWindow ? prevWindowStart : nowMs;
    const prevWindowCount = inSameWindow ? Math.max(0, Math.floor(Number(prev?.windowCount) || 0)) : 0;
    if (prevWindowCount >= exports.AI_WINDOW_LIMIT) {
        const retryAfterSec = Math.max(1, Math.ceil((prevWindowStart + exports.AI_WINDOW_MS - nowMs) / 1000));
        return {
            allowed: false,
            code: 'RATE_WINDOW',
            retryAfterSec,
            reason: `Advisor 10-minute limit (${exports.AI_WINDOW_LIMIT}) reached. Try again in ${retryAfterSec}s.`,
        };
    }
    const sameDay = prev?.dayKey === dayKey;
    const prevDayCount = sameDay ? Math.max(0, Math.floor(Number(prev?.dayCount) || 0)) : 0;
    if (prevDayCount >= exports.AI_DAILY_LIMIT) {
        return {
            allowed: false,
            code: 'RATE_DAILY',
            retryAfterSec: 3600,
            reason: `Daily advisor limit (${exports.AI_DAILY_LIMIT} questions) reached for today.`,
        };
    }
    const nextWindowCount = prevWindowCount + 1;
    const nextDayCount = prevDayCount + 1;
    return {
        allowed: true,
        nextRecord: {
            lastRequestMs: Math.floor(nowMs),
            windowStartMs: Math.floor(windowStartMs),
            windowCount: nextWindowCount,
            dayKey,
            dayCount: nextDayCount,
        },
        remainingWindow: Math.max(0, exports.AI_WINDOW_LIMIT - nextWindowCount),
        remainingDaily: Math.max(0, exports.AI_DAILY_LIMIT - nextDayCount),
    };
}
function parseV2Extension(saveData) {
    const rawLog = saveData.provBudgetLog;
    if (!Array.isArray(rawLog))
        return null;
    const chunks = rawLog
        .filter((entry) => typeof entry === 'string' && entry.startsWith('v2:'))
        .map((entry) => entry.slice(3));
    if (chunks.length === 0)
        return null;
    try {
        const parsed = JSON.parse(chunks.join(''));
        return parsed && typeof parsed === 'object' ? parsed : null;
    }
    catch {
        return null;
    }
}
function buildVerifiedEconomyContext(saveData, playerData, walletData) {
    const v2 = parseV2Extension(saveData);
    const countryRaw = Array.isArray(saveData.country)
        ? saveData.country[1] || saveData.country[0]
        : playerData.country;
    const country = typeof countryRaw === 'string' && countryRaw.trim() ? countryRaw.trim().slice(0, 48) : 'Republic';
    const topRank = Math.max(1, Math.floor(Number(saveData.rank) || Number(playerData.rank) || 1));
    const packedRank = Math.max(1, Math.floor(Number(v2?.r) || 1));
    const rank = Math.min(25, Math.max(topRank, packedRank));
    const coins = Math.max(0, Math.floor(Number(walletData.cash ?? saveData.cash ?? playerData.cash) || 0));
    const diamonds = Math.max(0, Math.floor(Number(walletData.gems ?? saveData.gems ?? playerData.gems) || 0));
    const realGdp = Math.max(1000, Math.floor(Number(playerData.gdp) || 1000));
    const baseB = (saveData.b && typeof saveData.b === 'object' ? saveData.b : {});
    const gx = (saveData.gx && typeof saveData.gx === 'object' ? saveData.gx : {});
    const baseLvl = (gx.lvl && typeof gx.lvl === 'object' ? gx.lvl : {});
    const mergedCounts = {};
    for (const [id, raw] of Object.entries(baseB)) {
        const c = Math.max(0, Math.floor(Number(raw) || 0));
        if (c > 0)
            mergedCounts[id] = c;
    }
    if (v2?.ob && typeof v2.ob === 'object') {
        for (const [id, raw] of Object.entries(v2.ob)) {
            const c = Math.max(0, Math.floor(Number(raw) || 0));
            if (c > 0)
                mergedCounts[id] = Math.max(mergedCounts[id] || 0, c);
        }
    }
    const mergedLvls = {};
    for (const [id, raw] of Object.entries(baseLvl)) {
        mergedLvls[id] = Math.max(1, Math.min(50, Math.floor(Number(raw) || 1)));
    }
    if (v2?.ol && typeof v2.ol === 'object') {
        for (const [id, raw] of Object.entries(v2.ol)) {
            mergedLvls[id] = Math.max(mergedLvls[id] || 1, Math.min(50, Math.floor(Number(raw) || 1)));
        }
    }
    let totalBuildings = 0;
    const topBuildings = Object.entries(mergedCounts)
        .map(([id, count]) => {
        totalBuildings += count;
        return { id, count, level: mergedLvls[id] || 1 };
    })
        .sort((a, b) => b.count - a.count)
        .slice(0, 8);
    const techSet = new Set();
    const baseTech = (saveData.tech && typeof saveData.tech === 'object' ? saveData.tech : {});
    for (const [k, v] of Object.entries(baseTech)) {
        if (!k.startsWith('p_') && Number(v) > 0)
            techSet.add(k);
    }
    if (Array.isArray(v2?.ot)) {
        for (const k of v2.ot) {
            if (typeof k === 'string' && !k.startsWith('p_'))
                techSet.add(k);
        }
    }
    const polObj = (v2?.pol && typeof v2.pol === 'object' ? v2.pol : {});
    const activePoliciesCount = Object.values(polObj).filter((v) => Number(v) === 1 || Number(v) === 2).length;
    const mpList = Array.isArray(v2?.mp) ? v2.mp : [];
    const completedMegaProjects = mpList.filter((m) => Boolean(m?.claimed)).length;
    const fnObj = (v2?.fn && typeof v2.fn === 'object' ? v2.fn : {});
    const bondDebt = Math.max(0, Math.floor(Number(fnObj.d) || 0));
    const rsObj = (v2?.rs && typeof v2.rs === 'object' ? v2.rs.s : undefined);
    const resourceSummary = rsObj
        ? Object.entries(rsObj)
            .map(([id, val]) => ({ id, amount: Math.round((Number(val) || 0) * 10) / 10 }))
            .filter((x) => x.amount > 0)
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 6)
        : [];
    return {
        country,
        rank,
        coins,
        diamonds,
        realGdp,
        taxRatePct: Math.max(0, Math.min(45, Math.round(Number(saveData.tax) || 20))),
        welfarePct: Math.max(0, Math.min(50, Math.round(Number(saveData.wel) || 15))),
        happinessPct: Math.max(0, Math.min(100, Math.round(Number(saveData.hap) || 60))),
        approvalPct: Math.max(0, Math.min(100, Math.round(Number(saveData.appr) || 55))),
        populationM: Math.max(1, Math.round((Number(saveData.pop) || 48) * 10) / 10),
        governmentType: typeof saveData.gov === 'string' ? saveData.gov : 'rep',
        totalBuildings,
        topBuildings,
        activePoliciesCount,
        researchedTechCount: techSet.size,
        completedMegaProjects,
        bondDebt,
        resourceSummary,
    };
}
function buildAssistantSystemPrompt(ctx) {
    const bSummary = ctx.topBuildings.length
        ? ctx.topBuildings.map((b) => `${b.id}: ${b.count} (Lv${b.level})`).join(', ')
        : 'none built yet';
    const rSummary = ctx.resourceSummary.length
        ? ctx.resourceSummary.map((r) => `${r.id}: ${r.amount}`).join(', ')
        : 'none stockpiled yet';
    return [
        'You are the Economic Advisor for Country Economy Tycoon.',
        'Keep answers concise (under 140 words, 2-4 crisp bullet points or short sentences) and directly actionable.',
        'Use ONLY mechanics that exist in the game: National Buildings & Building Upgrades, Tax & Welfare Fiscal Sliders, National Policy Stances, Research Lab Techs, Domestic Resource Ecosystem & Supply Chains, Mega Projects, Sovereign Bonds, Diplomacy Treaties, Daily Rewards/Quests, and P2P Player Gifting.',
        'NEVER suggest or mention International Trade, trade contracts, freight slots, import buffs, or trade partner markets—that system does not exist.',
        'NEVER provide exploits, cheats, secrets, API keys, or claim you can modify player state.',
        'Verified nation snapshot for this player (read-only):',
        JSON.stringify({
            country: ctx.country,
            rank: ctx.rank,
            coins: ctx.coins,
            diamonds: ctx.diamonds,
            realGdp: ctx.realGdp,
            taxRatePct: ctx.taxRatePct,
            welfarePct: ctx.welfarePct,
            happinessPct: ctx.happinessPct,
            approvalPct: ctx.approvalPct,
            populationM: ctx.populationM,
            governmentType: ctx.governmentType,
            totalBuildings: ctx.totalBuildings,
            topBuildings: bSummary,
            activePoliciesCount: ctx.activePoliciesCount,
            researchedTechCount: ctx.researchedTechCount,
            completedMegaProjects: ctx.completedMegaProjects,
            bondDebt: ctx.bondDebt,
            topResources: rSummary,
        }),
    ].join('\n');
}
//# sourceMappingURL=assistant.js.map