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

## Autonomous Economy, Clock & Synchronization Hardening Audit
1. **Offline Earnings Cap & Anti-Clock-Manipulation Hardening**:
   - **Finding**: `OFFLINE_CAP_SEC` was set to `28_800` (8 hours) instead of the strict `1_800`s (30-minute) limit; sleep/wake offline credit in `src/App.tsx` read local clock elapsed time without re-validating Firestore server timestamp when signed in and waited for coalesced sync rather than flushing immediately; quick sign-in refreshes could replay offline/daily checks before `serverTimestamp()` calibration resolved; and `lastDaily` / `streak` lacked monotonic conflict preservation in `resolveWalletRevisionConflict`.
   - **Remediation**: Enforced `OFFLINE_CAP_SEC = 1_800` (30 minutes) and strict `Math.min(actualOfflineSeconds, 1800)` * `0.20` (Rs. 100 online = Rs. 20 offline), re-verified server session timestamps asynchronously on tab/device wake before crediting offline earnings, deferred signed-in daily/offline entry checks until `serverTimeVerified` resolves, flushed immediate cloud sync (`performCloudSync(true)`) after entry checks and onboarding, and preserved newer server `lastDaily` / `streak` during sync conflicts.
2. **Double Server-Clock Offset & Stale Cache Invalidation**:
   - **Finding**: `App.tsx` (`giftsNowSrvMs`, `pendingIncomingGifts`, `GovtTab isUserActive`) and 10 UI components added `serverOffsetMs` a second time onto `state.t` (which already carries calibrated server time), distorting countdowns/cooldowns; and `buildSnapshotCacheKey` in `src/game/economy.ts` omitted secondary tax/spending sliders, approval, building counts, tech levels, infrastructure condition, and bond debt.
   - **Remediation**: Removed duplicate `+ serverOffsetMs` across all affected components and `App.tsx` memos, compared wall-clock activity timestamps directly with `Date.now()`, and completed `buildSnapshotCacheKey` coverage across all economic inputs.
3. **NaN/Invalid Quantity Guards, Synchronous Optimistic Rollback & Backend Rejection Parity**:
   - **Finding**: `bulkBuildingCost` returned `0` for `NaN`/`<= 0` quantities and `applyDemolishBuilding` / `applyBuyBuilding` did not uniformly reject non-finite or non-integer quantities; 15 server-backed economy actions left optimistic state active after server rejection or unexpected errors; `postEconomyEndpoint` fell back to client sync on active backend JSON 5xx errors; and `handlePurchaseBundle` skipped `cosmeticReceipts` creation.
   - **Remediation**: Guarded all purchase/demolish helpers against `NaN`/`Infinity`/non-positive/fractional inputs, captured `preOptimisticState` across all 15 server-backed economy handlers with synchronous `rollbackOptimisticMutation` on rejection or transport/unexpected errors, updated `classifyEconomyResponse` so active backend JSON errors return `rejected: true` while only missing static-host 404/HTML routes fall back, added per-item `cosmeticReceipts` creation in `handlePurchaseBundle`, and enforced current Asia/Karachi day keys on `dailyLimits/{limitId}` in `firestore.rules`.

## Version 2.10.1 Full Repository Audit & Hardening
1. **Cross-Endpoint `txId` Binding, `lastBuddyClaimDay` Preservation & Leaderboard Query Alignment**:
   - **Finding**: Economy and ad-milestone idempotency checks did not uniformly enforce operation `kind` and `targetId` binding across shared `economyReceipts/{txId}`, allowing cross-operation `txId` collisions; wallet updates in `server/economyHandlers.ts` and `server/adsHandlers.ts` dropped `lastBuddyClaimDay` when writing `players/{uid}/private/wallet`; `handleClaimReward` queried `players` with `limit: 200` above the `request.query.limit <= 100` cap in `firestore.rules`; and `handlePurchaseBooster` omitted the `economyRestriction` enforcement check.
   - **Remediation**: Updated `checkIdempotentReplay` and `checkAdClaimIdempotentReplay` to return `409 TX_ID_MISMATCH` on `kind` or `targetId` mismatch, preserved validated `lastBuddyClaimDay` values on every server wallet overwrite, clamped the reward leaderboard query limit to `100`, and enforced active `economyRestriction` checks inside `handlePurchaseBooster`.
2. **Avatar Storage, Social DM & Ad Appeal Safeguards**:
   - **Finding**: `server/avatarRoutes.ts` stored payloads only on `players/{uid}` rather than aligning with the dedicated `/avatars/{uid}` collection and `avatarVer` schema in `firestore.rules`; `handleMarkDmRead` in `server/socialHandlers.ts` did not verify thread `users` membership, used non-cryptographic `Math.random()` fallback IDs, and kept an unbounded in-memory rate-limit map; and `handleAiAdAppeal` in `server/aiAdsHandlers.ts` permitted repeated appeals for the same active restriction window.
   - **Remediation**: Updated `server/avatarRoutes.ts` to read/write `/avatars/{uid}` cleanly alongside `players/{uid}` `avatarVer` updates and cache invalidation; added explicit participant membership verification (`403 FORBIDDEN`) in `handleMarkDmRead`, `node:crypto` fallback DM IDs, and bounded TTL pruning on `dmBurstMap`; and rejected duplicate appeals during an active restriction with `409 APPEAL_ALREADY_SUBMITTED`.
3. **Client Concurrency, Write Queue Serialization & UI Stability**:
   - **Finding**: `handleBuyRank` and `handleClaimAdMilestone` in `src/App.tsx` lacked duplicate-request locks, `handleClaimAdMilestone` bypassed `UserCloudWriteQueue` and omitted cloud sync fingerprint updates, `handleBuyBooster` lacked local restriction state propagation on server `ECONOMY_RESTRICTED` rejections, `handleClaimMilestone`/`handleClaimWeeklyMission`/`handleClaimAchievement` left sync fingerprints stale after server success, `TopBar` memo comparison omitted `sub.exp` and `queueSub` changes, the desktop navigation menu mislabeled the ecosystem view as Banking & Debt, and `RewardsDashboard` recomputed daily slot state on every 1-second simulation tick.
   - **Remediation**: Added `rankBuyBusyRef` and `adClaimBusyRef`, routed `handleClaimAdMilestone` through `getWriteQueue`, updated save/metrics fingerprints and restriction handling consistently across client reward/booster/ad handlers, updated `TopBar` memo comparisons and renamed the desktop label to Ecosystem & Finance, and stabilized `RewardsDashboard` daily view dependencies.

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
- **Autonomous Economy, Clock & Synchronization Regression PoC Checks**:
  - Verified in `src/game/rules.test.ts` and `server/economyHandlers.test.ts` that `OFFLINE_CAP_SEC === 1_800` (30m) and `OFFLINE_RATE === 0.20`, an 8-hour offline gap caps strictly at 30 minutes (`1800`s), Rs. 100 online earnings produce Rs. 20 offline earnings (never `1.20x`), immediate duplicate calls and `NaN` `lastDaily` do not re-grant rewards, and bundle purchases record immutable `cosmeticReceipts/{itemId}` per newly unlocked item.
  - Verified in `src/game/economy.test.ts` that `NaN`, `0`, negative, `Infinity`, and fractional quantities fail safely with zero balance/building mutation, and `computeEconomySnapshot` invalidates cleanly on secondary tax sliders (`rd`) and approval (`appr`) changes.
  - Verified in `src/firebase/syncEngine.test.ts` that `resolveWalletRevisionConflict` preserves newer server `lastDaily`/`streak`/`offClaimT`, and `classifyEconomyResponse` treats backend JSON 5xx errors as server rejections rather than falling back to client state.
  - Verified in `firestore.rules.test.ts` + `npx eslint firestore.rules` that `/dailyLimits/{limitId}` enforces current Asia/Karachi day keys via `isCurrentDailyLimitId(limitId)`.
- **Version 2.10.1 Full Audit Regression Verification**:
  - Verified in `server/economyHandlers.test.ts`, `server/adsHandlers.test.ts`, `server/aiAdsHandlers.test.ts`, and `server/socialHandlers.test.ts` that `txId` reuse across mismatched endpoints/milestones returns `409 TX_ID_MISMATCH`, `lastBuddyClaimDay` survives server wallet updates across both economy mutations and ad milestones, `handleClaimReward` enforces `limit: 100`, active `economyRestriction` blocks `handlePurchaseBooster` (`403 ECONOMY_RESTRICTED`), `handleMarkDmRead` rejects non-participants (`403 FORBIDDEN`), and duplicate AI ad appeals within the same restriction window fail with `409 APPEAL_ALREADY_SUBMITTED`.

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

## Version 2.19.1 Production Timer Anti-Cheat & Synchronization Audit

### Root-Cause Findings (`PRODUCTION_TIMER_MANIPULATION`)
A full end-to-end trace across `src/App.tsx`, `src/firebase/api.ts`, `src/game/rules.ts`, and `server/economyHandlers.ts` established that `"PRODUCTION_TIMER_MANIPULATION"` was emitted exclusively in `handleSyncSessionTick` (`server/economyHandlers.ts`) whenever `prevTickMs > 0 && rawDeltaSec > Math.max(45, serverElapsedSec + 30)`. Five distinct client/server synchronization defects caused legitimate players to hit false-positive 30-minute restrictions (`ECONOMY_RESTRICTION_DURATION_MS = 1_800_000`) or left timing loopholes open:
1. **Immediate Entry Sync-Tick Collision**: `lastServerSessionTickAtRef` started at `0` on mount/sign-in, firing an immediate `sync-session-tick` concurrently with cloud-entry `claimOfflineEarningsOnline` so both raced over `players/{uid}/private/economySession.lastActiveTickMs`.
2. **Unserialized Lifecycle Syncs**: Visibility transitions (`visible`/`hidden`), network reconnect (`online`), PWA updates (`flushBeforePwaReload`), wake-from-sleep `claimOfflineEarningsOnline`, and 25-second periodic ticks executed asynchronously out of order.
3. **Absent Server Handoff, Update & Overlap Context**: `handleSyncSessionTick` did not correlate `sessionData.sid` handoffs (tab reloads / SW restarts / updates), `appVersion` transitions, `tickSeq` ordering, `txId` idempotency, or recent `lastOfflineClaimMs` windows (`<= 45s`).
4. **Unbounded Offline & Retry Delta Accumulation**: `activeDeltaSecAccRef` continued growing while offline or across transient network errors, sending a multi-minute burst (`clientActiveDeltaSec > 45`) on the next reconnect tick.
5. **Single-Spike Instant Punishment & Unverified Save Anchor**: Any single borderline delta discrepancy triggered an immediate 30-minute ban without corroboration or structured discrepancy logs, while `handleClaimOfflineEarnings` trusted `saves/{uid}.t` even immediately after an active `economySession.lastActiveTickMs` tick within the same live session.

### False-Positive Prevention & Anti-Cheat Hardening
- **Serialized Client Clock & Session Sync (`src/game/sessionSync.ts`, `src/App.tsx`, `src/firebase/api.ts`)**:
  - Added `SessionSyncCoordinator` to serialize `syncEconomySessionTickOnline` and `claimOfflineEarningsOnline` on a strict per-`(uid, authSeq)` FIFO queue (`enqueueSerialized`), track `tickSeq`, bound offline/online pending deltas (`<= 25s` offline / `<= 35s` online), and use transition epochs to prevent stale pre-sleep/pre-reload delta restoration.
  - Added `advanceClockAndResolveNow` + `createClockAnchorSnapshot` using monotonic `performance.now()` vs wall-clock deltas: sleep/background resume gaps (`> 60s` while hidden) are recognized as non-cheating `sleep_or_resume_gap`, whereas mid-session active OS clock jumps (`active_clock_jump`) freeze client queues near monotonic elapsed time.
  - Confirmed all six flagship UI themes (`liquid_glass`, `claymorphism`, `futuristic_neon`, `fintech_pro`, `aurora_glass`, `neumorphism`) update only cosmetic theme state (`applySelectTheme`) without touching production, tax, offline, or session timestamps.
- **Server-Authoritative Verification & Corroborated Detection (`server/economyHandlers.ts`)**:
  - Added `txId` idempotent replay (`economySession.recentTickTxIds` 8-entry ring buffer; `200 idempotentReplay: true` on exact match, `409 TX_ID_MISMATCH` on altered telemetry) and out-of-order `tickSeq` rejection (`syncStatus: 'resynced'` without rolling timestamps backward).
  - Separated legitimate `isSessionHandoff || isAppUpdateHandoff || hasRecentOfflineClaimOverlap` (`<= 600s`) and client-behind-server offsets (`rawClientNowMs < nowMs - 300_000`) into safe clamped resyncs (`syncStatus: 'resynced'`) with structured diagnostic logging instead of false bans.
  - Preserved strict enforcement against real cheats: extreme speed hacks (`rawDeltaSec > Math.max(120, serverElapsedSec * 2 + 45)` or `serverElapsedSec >= 5 && rawDeltaSec > serverElapsedSec * 2.5 + 30`) and sustained repeated anomalies (`>= 2` within 15m) immediately apply the server-authoritative 30m `PRODUCTION_TIMER_MANIPULATION` restriction.
  - Hardened `handleClaimOfflineEarnings` to clamp `lastTickAnchor` against active `economySession.lastActiveTickMs` during active-session `saves/{uid}.t` backdating attempts (`offline_anchor_mismatch`).
  - Recorded structured diagnostics (`detectionId`, `violationCode`, `reasonCode`, `confidence`, `syncStatus`, `sessionId`, `previousSessionId`, `requestId`, `tickSeq`, `clientVersion`, `previousVersion`, `syncReason`, `serverTimestampMs`, client/server clock deltas) in server-only `players/{uid}/private/economyAbuse.recentSyncDiscrepancies` (capped at 20 entries) and `players/{uid}/economyViolations/{violationId}` without exposing sensitive internals to clients.

### PoC Verification (Version 2.19.1)
- **False-Positive Resilience (`server/economyHandlers.test.ts`, `src/game/sessionSync.test.ts`)**:
  - Verified that PWA reload/version upgrade (`2.19.0 -> 2.19.1`), app restart + session handoff (`sid` transition), offline reconnect surge, duplicate `txId` retry replay, wake-from-sleep + concurrent offline claim, client clock behind server (`-10m`), single borderline network jitter, and cycling across all 6 UI themes (`liquid_glass`, `claymorphism`, `futuristic_neon`, `fintech_pro`, `aurora_glass`, `neumorphism`) execute with **zero cheating restrictions**, preserve `violationCount === 0`, and emit structured audit entries in `recentSyncDiscrepancies`.
- **Exploit Detection & Replay / Clock Tampering Checks (`server/economyHandlers.test.ts`, `src/game/sessionSync.test.ts`)**:
  - **PoC 1 (Extreme Speed Hack)**: Submitting `clientActiveDeltaSec: 150` over `10s` server elapsed immediately returned `403 ECONOMY_RESTRICTED` (`PRODUCTION_TIMER_MANIPULATION`) with `high` confidence violation evidence.
  - **PoC 2 (Sustained Moderate Speed Hack)**: Strike 1 (`65s` over `25s`) clamped active delta safely (`<= 50s` total) with `syncStatus: 'resynced'`; Strike 2 triggered immediate `403 PRODUCTION_TIMER_MANIPULATION`.
  - **PoC 3 (`txId` Replay Tampering)**: Reusing `shared_tick_tx_99` with altered `clientActiveDeltaSec` returned `409 TX_ID_MISMATCH`.
  - **PoC 4 (Active-Session `saves/{uid}.t` Backdating)**: Manually backdating `saves/{uid}.t` by 8 hours mid-session right after an active tick yielded `credited === 0` on `handleClaimOfflineEarnings`.
  - **PoC 5 (Active OS Clock Jump Freeze)**: Advancing client `Date.now()` by +1 hour in 1s of monotonic `performance.now()` time froze client queue resolution (`protectedNowMs === t0 + 1_000`) and prevented premature completion of a 12-second `greenhouses` build timer.
- **Automated Regression Suite**:
  - Executed `npx tsx --test src/**/*.test.ts server/*.test.ts firestore.rules.test.ts`: **292/292 tests passed (0 failed, 0 skipped)**.

