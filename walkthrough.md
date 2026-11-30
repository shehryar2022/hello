# Security Summary

## Audit Overview & Threat Model
This audit covered the full **Country Economy Tycoon (`pakora-tab`)** codebase—React client, Three.js 3D renderer, Express API server, Firebase Cloud Functions, Firestore Security Rules, and schema blueprint—and executed a complete AI chatbot removal alongside wallet, economy, and multiplayer integrity hardening while preserving all legitimate player saves, wallets, ranks, and game mechanics.

## Key Vulnerabilities Remediated
1. **Unverified Client-Driven Economy & Duplicate Reward / Purchase Replay Risk**
   - **Finding**: Critical rewards (daily calendar slots, weekly missions, achievements, milestones, daily quests, challenges, charter stipends), cosmetic purchases, bundles, subscriptions, boosters, and diamond sticker unlocks could mutate state locally without atomic backend validation, ledger receipts, or idempotency keys.
   - **Remediation**: Implemented atomic transactional verification handlers in `server/economyHandlers.ts` mounted under `/api/economy/*` in `server.ts` (and mirrored in `functions/src/index.ts`). Every endpoint verifies Firebase Bearer auth tokens and allowed request origins, checks authoritative balances and prerequisite eligibility inside a single transaction, enforces idempotent `txId` replay via immutable `economyReceipts/{txId}`, records unique claim/ownership receipts (`rewardClaims/{claimId}`, `cosmeticReceipts/{itemId}`), increments `wallet.rev`, and synchronizes `saves/{uid}`, `players/{uid}/private/wallet`, and `players/{uid}` atomically. On rejected server mutations, `src/App.tsx` reconciles from authoritative cloud state.

2. **Sender & Metadata Spoofing in Multiplayer Chat, Notifications, and Province Leaderboards**
   - **Finding**: `globalChat` messages allowed arbitrary `name` and `cc` strings, `notifications` allowed DM `fromName` spoofing or trade notifications without confirming both sender and recipient belonged to the referenced trade, and `provinceLeaderboard` allowed mutating `provId` or mismatching `ownerName`/`countryCode`.
   - **Remediation**: Updated `firestore.rules` so `globalChat` requires `name` and `cc` to match the caller's `players/{uid}` document; `notifications` verifies caller existence, binds DM `fromName` to the sender's profile username, and verifies non-DM trade notifications reference a `trades/{tradeId}` document containing both sender and recipient via `existsAfter`/`getAfter`; and `provinceLeaderboard` enforces immutable `provId` plus exact profile `ownerName` and `countryCode` matching.

3. **Mega Project Progress Jump & Premature Completion Bypass**
   - **Finding**: Owners could submit unbounded `progressMs` increments or immediately resolve a project as `done` right after starting.
   - **Remediation**: Bounded single-tick `progressMs` deltas in `firestore.rules` (`<= 300000` ms) and enforced minimum elapsed server time (`request.time >= existing().startedAt + duration.value(30, 's')`) before setting `status == 'done'`.

4. **Economy Loopholes & Client Reliability Defects**
   - **Finding**:
     - Sovereign bond borrowing (`applyBorrowBond` in `src/game/ecosystem16.ts`) lacked an upper cash clamp at `1e13`, risking rejection by Firestore save rules (`cash <= 10000000000000`).
     - Dynamic event choices with `costPctCash > 0` scaled to `0` when player cash was `0` (`GovtTab.tsx` / `applyResolveDynamicEvent`).
     - Demolishing the final building of a type (`applyDemolishBuilding` in `src/game/economy.ts`) left orphaned upgrade queue slots.
     - `City3D.tsx` unmounted its WebGL mount container during `webglLost`, preventing `webglcontextrestored` recovery, while `CityEngine.ts` recreated static terrain/infrastructure meshes without disposing prior geometries/materials.
   - **Remediation**: Clamped bond proceeds at `1e13`, introduced a `1_000` Coin minimum cost for `costPctCash > 0` crisis options via `getDynamicEventChoiceCost`, pruned orphaned `upgQueue` entries on demolition and unowned tick slots, kept the WebGL mount div alive during context loss, and added `disposeObjectChildren` cleanup for static scene groups.

5. **Complete AI Chatbot & Gemini Dependency Removal**
   - **Finding**: Deprecated AI Economic Advisor UI, API routes (`/api/chat`, `/api/ai/status`, `/api/ai/upgrade`), Cloud Function (`geminiEconomyAssistant`), `@google/genai` dependencies, and `private/aiAssistant` / `aiTransactions` / `aiConversations` rules and blueprint schemas created unnecessary surface area and Gemini API key coupling.
   - **Remediation**: Deleted all AI Assistant frontend, backend, Cloud Function, test, CSS, and Firestore rule/schema artifacts while retaining all legitimate in-game simulation systems (`p_ai` policy, `ai_research_campus`, `ai_analytics`, `ai_corridor`) and non-AI Cloud Functions (`verifyNationalRankPromotion`, `verifyCosmeticPurchase`, `verifyRewardClaim`).

## PoC Verification

### Verification Scope & Evidence
- **Zero AI Chatbot Leftovers**: Verified via repository-wide grep across `src`, `server`, `server.ts`, `functions/src`, `firestore.rules`, `firebase-blueprint.json`, `security_spec.md`, `package.json`, and `functions/package.json` with zero matches (`ZERO_AI_LEFTOVERS`).
- **Firestore Security Rules & Blueprint Coverage**:
  - `npx eslint firestore.rules` passed with zero warnings or errors.
  - `firestore.rules.test.ts` verified 16/16 collection matchers aligned with `firebase-blueprint.json`, immutable receipt write guards (`allow update, delete: if false;` on `rewardClaims`, `cosmeticReceipts`, `economyReceipts`), author/participant binding on `globalChat` and `notifications`, bounded `projects` tick/completion timing, and `provinceLeaderboard` identity binding.
- **Economy Transaction & Unit Tests**:
  - `server/economyHandlers.test.ts` verified auth/origin rejection (`401`/`403`), atomic rank promotion + idempotent replay, cosmetic receipt duplicate blocking, server-clock period enforcement across reward claims, and server-side deductions for subscriptions, boosters, and sticker crates/unlocks.
  - Full test suite across `server/economyHandlers.test.ts`, `firestore.rules.test.ts`, `src/game/*.test.ts`, and `src/firebase/*.test.ts` executed cleanly with all tests passing.
- **TypeScript, Production Build & Browser Smoke Verification**:
  - Verified full TypeScript check (`tsc --noEmit`), Vite production build, Firebase Functions TypeScript compilation (`npx --prefix functions tsc`), and live headless browser rendering at desktop (`1440x900`) and mobile (`390x844`) viewports with zero runtime page/console errors and verified absence of any AI Assistant tab or chatbot surface.

## Version 2.2 Release Hardening
- **Vercel Serverless `/api/*` Routing Repair**:
  - Added native Vercel Serverless Functions across `/api/social/*`, `/api/economy/*`, `/api/profile/avatar.ts`, and `/api/profile/avatar/[uid].ts` forwarding to shared `server/socialHandlers.ts`, `server/economyHandlers.ts`, and `server/avatarRoutes.ts`.
  - Updated `server/httpHelpers.ts` (`Buffer` body parsing, explicit `application/json; charset=utf-8` headers, `OPTIONS`/`DELETE`/`HEAD` CORS support), `server.ts` (`/api` JSON 404 fallback), `vercel.json` (`no-store` cache headers for `/api/(.*)` and `/version.json`), and hardened `postEconomyEndpoint` / `postSocialEndpoint` in `src/firebase/api.ts` so HTML fallback responses cannot masquerade as business-rule rejections.
- **Multiplayer Profile Picture Synchronization**:
  - Synced own avatar saves/removals directly with Firestore public `players/{uid}.avatarUrl` (`syncOwnAvatarToProfile`), added Bearer-authenticated + Firestore cloud fallback in `src/services/avatarService.ts`, updated `mergeProfileFields` in `src/firebase/presence.ts` to clear deleted photos cleanly, wired synchronous memory caching in `PlayerAvatar.tsx`, and connected missing avatar bindings across `ProfileModal`, `SettingsModal`, `GiftTableModal`, and DM threads.
- **Performance & WebGL Persistence**:
  - Kept a single persistent `HeroPanel` / `City3D` WebGL instance mounted via React Portal (`HeroSlot` + `createPortal`) across tab transitions so switching between `Home`, `Buildings`, and other tabs never destroys or rebuilds the Three.js `WebGLRenderer`.
  - Added selective `memo` comparators across `HeroPanel`, `HomeDashboard`, `City3D`, and `GovtTab` to stop 1Hz simulation tick re-render cascades.

## Version 2.3 Engineering, Spark Multiplayer, Avatar Sync & Verification

### Implemented Fixes & Security Safeguards
1. **Cross-Account Avatar Storage Caching & Live Synchronization**:
   - Fixed `savePlayerAvatar` and offline/fallback reads in `src/services/avatarService.ts` to validate and cache tokenized `https://` Firebase Storage URLs via `isAcceptableAvatarUrl` without posting Storage URLs to the base64-only `/api/profile/avatar` endpoint.
   - Wired explicit empty-string (`""`) avatar clearing through `TopBar`, `HomeDashboard`, `GiftTableModal` (`compose` and `review`), `loadCloudSession`, and `FriendsPanel`/`GiftsTab`, plus Storage orphan cleanup on failed `players/{uid}` profile writes in `src/App.tsx`.
   - Prioritized active social peer listeners (`subscribeActivePeerProfiles`) for `profileView`, `dmRecipient`, DM threads, pending requests, friendships, and blocked accounts (up to 60 UIDs).
2. **Free-Tier Firebase Spark Multiplayer & Privacy Hardening**:
   - Hardened `firestore.rules` so accepting a `friendRequests` document or creating/updating a `friendships` document requires that neither party has blocked the other, validated cleanly with `@firebase/eslint-plugin-security-rules`.
   - Updated `blockPlayerSpark` in `src/firebase/socialSpark.ts` to cancel/reject pending deterministic `friendRequests` alongside un-friending, switched `cancel`/`reject` to `updateDoc`, preserved exact `username` casing on notification `fromName` writes, and preserved fractional Buddy Coins (`Math.round(n * 10) / 10`).
   - Added `/firestore.indexes.json` confirming single-field/automatic query compatibility on the Spark free tier, auto-marked active suppressed DM notifications as read in `src/App.tsx`, filtered blocked users out of pending badges/lists in `FriendsPanel.tsx` and `PlayersTab.tsx`, and added `dayKey` dependency for midnight Asia/Karachi Buddy Streak rollovers.
3. **Vercel `/api/*` Routing & Version 2.3 Release Metadata**:
   - Tightened `/vercel.json` SPA fallback regex (`/((?!api(?:/|$)).*)`) so bare `/api` and `/api/*` routes are never rewritten to `index.html`.
   - Verified `CURRENT_APP_VERSION = '2.3'` in `src/game/changelog.ts`, `package.json`, Settings, and the interactive What's New v2.3 release notes.

### Verification Scope (Local)
- `npx eslint firestore.rules`: passed with zero warnings/errors.
- `npx tsx --test firestore.rules.test.ts server/*.test.ts src/**/*.test.ts src/**/**/*.test.ts`: **148/148** unit tests passed across rules assertions, all 17 Vercel API handlers, avatar URL validation/caching, Buddy Streaks, economy invariants, and UI helpers.
- `tsc --noEmit` (`lint_applet`) and Vite production build (`compile_applet`): succeeded cleanly.
- Live Express dev server (`http://localhost:3000`): `curl` verified JSON responses for `/version.json`, `/api/profile/avatar/demo` (200 JSON), `POST /api/social/friend-request` unauthenticated (401 JSON), and unknown `/api/does-not-exist` (404 JSON).
- Headless Chromium (`playwright-cli`) verified desktop (`1440x900`) and mobile (`390x844`) layouts across Home, 3D City, Buildings, Leaderboard gate, What's New v2.3, Settings, and Profile Photo modal with zero runtime console errors.
- **Scope note**: Live multi-account Firebase Auth/Firestore/Storage rules execution and live Vercel cloud deployment were verified by unit tests, static rule/schema analysis, ESLint security rules, and local server/browser smoke tests rather than against live multi-user production accounts.
