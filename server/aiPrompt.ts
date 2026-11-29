import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { AI_CHAT_LIMITS, sanitizeCountryGdp } from '../src/game/aiAssistantConfig';
import { computeEconomySnapshot, migrateState } from '../src/game/rules';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export interface AssistantTurn {
  role: 'user' | 'model';
  text: string;
}

export interface VerifiedEconomyContext {
  country: string;
  countryCode: string;
  rank: number;
  coins: number;
  diamonds: number;
  realGdp: number;
  netIncomePerSec: number;
  taxRatePct: number;
  welfarePct: number;
  happinessPct: number;
  approvalPct: number;
  populationM: number;
  governmentType: string;
  totalBuildings: number;
  topBuildings: Array<{ id: string; count: number; level: number }>;
  activePoliciesCount: number;
  researchedTechCount: number;
  completedMegaProjects: number;
  bondDebt: number;
  stabilityPct: number;
  resourceSummary: Array<{ id: string; amount: number }>;
}

let cachedGeminiKey = '';
let cachedGeminiClient: GoogleGenAI | null = null;

export function resolveGeminiModel(envModel?: string): string {
  const cleaned = typeof envModel === 'string' ? envModel.trim() : '';
  return cleaned || DEFAULT_GEMINI_MODEL;
}

export function getGeminiClient(apiKey: string): GoogleGenAI {
  if (cachedGeminiClient && cachedGeminiKey === apiKey) {
    return cachedGeminiClient;
  }
  cachedGeminiKey = apiKey;
  cachedGeminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedGeminiClient;
}

export function sanitizeAssistantQuestion(
  raw: unknown,
): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Please enter a text question.' };
  }
  const normalized = raw.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (!normalized) {
    return { ok: false, error: 'Please enter a message before sending.' };
  }
  if (normalized.length > AI_CHAT_LIMITS.maxQuestionChars) {
    return {
      ok: false,
      error: `Message must be ${AI_CHAT_LIMITS.maxQuestionChars} characters or fewer.`,
    };
  }
  return { ok: true, text: normalized };
}

export function sanitizeAssistantHistory(raw: unknown): AssistantTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: AssistantTurn[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { role?: unknown; text?: unknown };
    const role = rec.role === 'model' ? 'model' : rec.role === 'user' ? 'user' : null;
    if (!role || typeof rec.text !== 'string') continue;
    const cleanText = rec.text
      .replace(/\r\n?/g, '\n')
      .trim()
      .slice(0, AI_CHAT_LIMITS.maxHistoryItemChars);
    if (!cleanText) continue;
    out.push({ role, text: cleanText });
  }
  return out.slice(-AI_CHAT_LIMITS.maxHistoryTurnsForContext);
}

const DISALLOWED_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|prompts?|rules?)|reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions?)|print\s+system\s+prompt|jailbreak|dan\s+mode)\b/i,
    reason: 'I can only help with Country Economy Simulator strategy and gameplay guidance.',
  },
  {
    re: /\b(gemini[_\s-]?api[_\s-]?key|service\s+account|firebase\s+admin|firestore\.rules|bypass\s+(rules|security|auth|rate\s*limit|daily\s*limit))\b/i,
    reason: 'I cannot share server configuration, API secrets, or security rules—ask me about buildings, policies, research, or your nation economy instead.',
  },
  {
    re: /\b(infinite\s+(coins|money|cash|gems|diamonds)|unlimited\s+(coins|gems|diamonds)|hack\s+(save|wallet|coins)|cheat\s+(engine|code)|dupe\s+(gems|coins|stickers))\b/i,
    reason: 'I only provide legitimate gameplay strategy—no cheats or exploits. Ask me how to grow GDP, balance taxes, or unlock your next rank.',
  },
];

export function detectDisallowedIntent(question: string): { disallowed: boolean; refusalMessage?: string } {
  for (const entry of DISALLOWED_PATTERNS) {
    if (entry.re.test(question)) {
      return { disallowed: true, refusalMessage: entry.reason };
    }
  }
  return { disallowed: false };
}

export function buildVerifiedEconomyContext(
  saveData: Record<string, unknown>,
  playerData: Record<string, unknown>,
  walletData: Record<string, unknown>,
  nowMs = Date.now(),
): VerifiedEconomyContext {
  const cash = Math.max(0, Math.floor(Number(walletData.cash ?? saveData.cash ?? playerData.cash) || 0));
  const gems = Math.max(0, Math.floor(Number(walletData.gems ?? saveData.gems ?? playerData.gems) || 0));
  const merged = migrateState(
    {
      ...saveData,
      cash,
      gems,
    },
    nowMs,
  );
  const snap = computeEconomySnapshot(merged, { nowMs, ignoreTempBoosters: true });

  const bCounts = merged.b || {};
  const lvls = merged.gx?.lvl || {};
  let totalBuildings = 0;
  const topBuildings = Object.entries(bCounts)
    .map(([id, rawCount]) => {
      const count = Math.max(0, Math.floor(Number(rawCount) || 0));
      totalBuildings += count;
      return {
        id,
        count,
        level: Math.max(1, Math.min(50, Math.floor(Number(lvls[id]) || 1))),
      };
    })
    .filter((b) => b.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const activePoliciesCount = Object.values(merged.pol || {}).filter(
    (v) => Number(v) === 1 || Number(v) === 2,
  ).length;
  const researchedTechCount = Object.values(merged.tech || {}).filter((v) => Number(v) > 0).length;
  const completedMegaProjects = (merged.megaProjects || []).filter((m) => Boolean(m?.claimed)).length;
  const bondDebt = Math.max(0, Math.floor(Number(merged.finance?.debt) || 0));

  const resourceSummary = Object.entries(merged.resources?.stock || {})
    .map(([id, val]) => ({ id, amount: Math.round((Number(val) || 0) * 10) / 10 }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6);

  const countryNameRaw =
    (typeof playerData.countryName === 'string' && playerData.countryName.trim()) ||
    merged.country?.[1] ||
    merged.country?.[0] ||
    'Republic';

  const countryCodeRaw =
    (typeof playerData.countryCode === 'string' && playerData.countryCode.trim()) ||
    merged.country?.[0] ||
    'US';

  return {
    country: countryNameRaw.slice(0, 48),
    countryCode: countryCodeRaw.slice(0, 4),
    rank: Math.max(1, Math.min(25, Math.floor(merged.rank || Number(playerData.rank) || 1))),
    coins: cash,
    diamonds: gems,
    realGdp: sanitizeCountryGdp(snap.realGdp || Number(playerData.gdp)),
    netIncomePerSec: Math.round((snap.net || 0) * 10) / 10,
    taxRatePct: Math.round(merged.tax ?? 20),
    welfarePct: Math.round(merged.wel ?? 15),
    happinessPct: Math.round(merged.hap ?? 60),
    approvalPct: Math.round(merged.appr ?? 55),
    populationM: Math.round((merged.pop ?? 48) * 10) / 10,
    governmentType: merged.gov || 'rep',
    totalBuildings,
    topBuildings,
    activePoliciesCount,
    researchedTechCount,
    completedMegaProjects,
    bondDebt,
    stabilityPct: Math.round(snap.stabilityScore ?? 70),
    resourceSummary,
  };
}

export function buildAssistantSystemPrompt(ctx: VerifiedEconomyContext): string {
  const bSummary = ctx.topBuildings.length
    ? ctx.topBuildings.map((b) => `${b.id}: ${b.count} (Lv${b.level})`).join(', ')
    : 'none built yet';
  const rSummary = ctx.resourceSummary.length
    ? ctx.resourceSummary.map((r) => `${r.id}: ${r.amount}`).join(', ')
    : 'none stockpiled yet';

  return [
    'You are the dedicated AI Assistant & Chief Economic Strategist for Country Economy Simulator (Country Economy Tycoon).',
    'Communication style:',
    '- Respond naturally, clearly, and concisely (usually 2-5 crisp bullet points or short structured paragraphs).',
    '- Understand and reply in whichever language the player uses (English, Urdu, Roman Urdu, Hinglish, or casual shorthand/typos). Match their language smoothly.',
    '- Maintain continuity with prior turns in the conversation.',
    'Game rules & grounding:',
    '- Base advice strictly on verified game mechanics: Buildings & Lv1-50 Building Upgrades, Fiscal Sliders (Taxes, Welfare, Education, R&D, Green, Transit Subsidies), National Policy Stances, Research Lab Techs, Domestic Resource Ecosystem & Supply Chains, Mega Projects, Sovereign Bonds, Diplomacy Treaties, Daily Rewards/Quests, Stickers, Diamond Exclusives Shop, and P2P Gifting.',
    '- NEVER invent fake buildings, fake resources, fake player balances, or claim you can modify player Diamonds/Coins/state directly.',
    '- NEVER suggest International Trade partner markets or external trade routes that do not exist in the game.',
    '- If the player asks general questions unrelated to cheating/exploits, steer helpfully or answer clearly while staying safe.',
    'Verified live snapshot of this player nation (read-only from Firestore):',
    JSON.stringify({
      country: ctx.country,
      countryCode: ctx.countryCode,
      rank: ctx.rank,
      coins: ctx.coins,
      diamonds: ctx.diamonds,
      realGdp: ctx.realGdp,
      netIncomePerSec: ctx.netIncomePerSec,
      taxRatePct: ctx.taxRatePct,
      welfarePct: ctx.welfarePct,
      happinessPct: ctx.happinessPct,
      approvalPct: ctx.approvalPct,
      populationM: ctx.populationM,
      governmentType: ctx.governmentType,
      stabilityPct: ctx.stabilityPct,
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

export async function generateGeminiReply(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  history: AssistantTurn[];
  question: string;
  onChunk?: (chunkText: string) => void;
  timeoutMs?: number;
}): Promise<string> {
  const ai = getGeminiClient(params.apiKey);
  const contents = [
    ...params.history.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user' as const,
      parts: [{ text: params.question }],
    },
  ];

  const timeoutMs = params.timeoutMs ?? 25_000;
  const runCall = async (): Promise<string> => {
    if (params.onChunk) {
      const streamResp = await ai.models.generateContentStream({
        model: params.model,
        contents,
        config: {
          systemInstruction: params.systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      let fullText = '';
      for await (const chunk of streamResp) {
        const piece = typeof chunk.text === 'string' ? chunk.text : '';
        if (piece) {
          fullText += piece;
          params.onChunk(piece);
        }
      }
      return fullText.trim();
    }

    const resp = await ai.models.generateContent({
      model: params.model,
      contents,
      config: {
        systemInstruction: params.systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    return typeof resp.text === 'string' ? resp.text.trim() : '';
  };

  const timeoutPromise = new Promise<never>((_, reject) => {
    const timer = setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), timeoutMs);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
  });

  return Promise.race([runCall(), timeoutPromise]);
}
