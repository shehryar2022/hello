export type ChangelogCategory = 'features' | 'improvements' | 'fixes' | 'removed' | 'notices';

export interface ChangelogSection {
  category: ChangelogCategory;
  title: string;
  items: Array<{
    id: string;
    title: string;
    description: string;
  }>;
}

export interface ChangelogEntry {
  version: string;
  badgeLabel: string;
  title: string;
  summary: string;
  releaseDate: string;
  sections: ChangelogSection[];
}

export const CURRENT_APP_VERSION = '2.19.3';

export const CHANGELOG_ENTRIES: readonly ChangelogEntry[] = [
  {
    version: '2.19.3',
    badgeLabel: 'Fix',
    title: 'Building Level Cap Restoration v2.19.3',
    summary:
      'Restored the maximum building upgrade level to 20 throughout gameplay, calculations, upgrade tiers, visual progression, achievements, and save migration while retaining the national revenue and building economy rebalance.',
    releaseDate: 'Dec 14, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Consistent Building Upgrade Limit',
        items: [
          {
            id: 'v2193-building-level-cap-20',
            title: 'Building Upgrades Capped at Level 20',
            description:
              'Restored Level 20 as the maximum for every building. Existing saved building levels above 20 are safely clamped to Level 20 instead of being reset, and upgrade tiers, achievements, and displayed progression now match the cap.',
          },
        ],
      },
    ],
  },
  {
    version: '2.19.2',
    badgeLabel: 'New',
    title: 'National Revenue & Building Economy Rebalance v2.19.2',
    summary:
      'Introduced Rs 300/min baseline national revenue for every country, reduced building output to 50% of its previous catalog rate, and increased building purchase and upgrade prices with a more gradual repeat-purchase curve to slow runaway treasury growth.',
    releaseDate: 'Dec 14, 2026',
    sections: [
      {
        category: 'improvements',
        title: 'More Deliberate National Economic Progression',
        items: [
          {
            id: 'v2192-starting-national-revenue',
            title: 'Rs 300/min Starting National Revenue',
            description:
              'Every country now receives a steady Rs 5/sec national revenue baseline, so new players have income from the beginning while building production remains a separate economic system.',
          },
          {
            id: 'v2192-building-income-rebalance',
            title: 'Building Output Rebalanced',
            description:
              'Building yields are now 50% of their previous base values across all 227 buildings. Upgrade previews, building cards, operational estimates, development scoring, and recommendations use the same adjusted income values.',
          },
          {
            id: 'v2192-building-cost-pacing',
            title: 'Higher Building Costs & Gradual Repeat-Purchase Scaling',
            description:
              'Building purchase and upgrade costs now use a 1.65× base cost factor, with a slightly steeper cost curve as players acquire more of the same building. Existing player cash, buildings, and save data are preserved.',
          },
        ],
      },
    ],
  },
  {
    version: '2.19.1',
    badgeLabel: 'New',
    title: 'Production Timer Sync Reliability & Fair-Play Protection v2.19.1',
    summary:
      'Hardened production timer synchronization across app updates, theme switching, page reloads, background/foreground switches, device sleep, and network reconnects so legitimate sessions never receive false restrictions while strengthening real anti-cheat accuracy.',
    releaseDate: 'Dec 10, 2026',
    sections: [
      {
        category: 'improvements',
        title: 'Seamless Timer Sync Across Updates, Themes & Reconnects',
        items: [
          {
            id: 'v2191-timer-sync-continuity',
            title: 'Zero-Interruption Update, Theme & Reload Recovery',
            description:
              'Eliminated sync-order races during game updates, service worker refreshes, page reloads, multi-tab handoffs, and switching between Liquid Glass, Claymorphism, Futuristic Neon, Fintech Pro, Aurora Glass, and Neumorphism.',
          },
          {
            id: 'v2191-network-sleep-resilience',
            title: 'Resilient Reconnect & Sleep/Wake Calibration',
            description:
              'Added idempotent request handling and clean clock resynchronization across offline disconnects, screen locks, device sleep wakeups, and tab switches without losing progress or misclassifying legitimate play.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Fair-Play Integrity & Exploit Defense',
        items: [
          {
            id: 'v2191-fairplay-hardening',
            title: 'Authoritative Wall-Clock Validation',
            description:
              'Strengthened server-verified protection against clock shifting, accelerated browser timers, duplicate offline claims, and out-of-order replay manipulation while preserving your Coins, Diamonds, saves, and progress.',
          },
        ],
      },
    ],
  },
  {
    version: '2.19.0',
    badgeLabel: 'Archive',
    title: 'Six-Theme Desktop & Mobile UI/UX Polish v2.19.0',
    summary:
      'Completed a full desktop and mobile responsive optimization across all six premium design systems—Liquid Glass, Claymorphism, Futuristic Neon, Fintech Pro, Aurora Glass, and Neumorphism—for sharper readability, effortless navigation, and smooth touch ergonomics.',
    releaseDate: 'Dec 10, 2026',
    sections: [
      {
        category: 'improvements',
        title: 'Desktop & Mobile Responsive Experience Across All Six Themes',
        items: [
          {
            id: 'v2190-desktop-mobile-layouts',
            title: 'Tuned Desktop Workspaces & Small-Screen Mobile Docks',
            description:
              'Balanced multi-column dashboard widths across 1024px–1920px+ displays and 1366×768 laptops, refined 360px–412px Android and PWA header spacing, added scrollable bounds to the More Views drawer, and enlarged mobile touch targets.',
          },
          {
            id: 'v2190-six-theme-contrast',
            title: 'High-Contrast Six-Theme Parity & Accessibility Polish',
            description:
              'Unified theme-aware contrast across alerts, update banners, leaderboard podiums, loading diagnostics, settings rows, and keyboard focus rings across Liquid Glass, Claymorphism, Futuristic Neon, Fintech Pro, Aurora Glass, and Neumorphism, with smoother reduced-motion and Low-FX support.',
          },
        ],
      },
    ],
  },
  {
    version: '2.18.0',
    badgeLabel: 'Archive',
    title: 'Fintech Pro, Aurora Glass & Neumorphism UI Design Systems v2.18.0',
    summary:
      'Expanded the Flagship UI catalog to six complete design systems by launching Fintech Pro, Aurora Glass, and Neumorphism alongside Liquid Glass, Claymorphism, and Futuristic Neon, while retiring Minimal Modern cleanly with all player saves and balances preserved.',
    releaseDate: 'Dec 10, 2026',
    sections: [
      {
        category: 'features',
        title: 'Three New Complete Game-Wide UI Design Systems',
        items: [
          {
            id: 'v2180-fintech-pro',
            title: 'Fintech Pro (525 Diamonds)',
            description:
              'Introduced an institutional navy-and-white financial terminal powered by Manrope and IBM Plex Mono tabular typography, crisp ledger cards, calibrated GDP market charts, and precision bullion & currency vectors.',
          },
          {
            id: 'v2180-aurora-glass',
            title: 'Aurora Glass (559 Diamonds)',
            description:
              'Launched a deep polar borealis prism interface featuring cyan, violet, and teal atmospheric gradients, floating detached glass navigation, Sora typography, and luminous glass icon containers.',
          },
          {
            id: 'v2180-neumorphism',
            title: 'Neumorphism (599 Diamonds)',
            description:
              'Crafted an authentic soft-dimensional pearl relief interface using Outfit and Nunito typography, raised tactile navigation, recessed inset stat wells, and embossed medallion currency icons.',
          },
        ],
      },
      {
        category: 'removed',
        title: 'Catalog Refinement & Preserved Classics',
        items: [
          {
            id: 'v2180-minimal-retired',
            title: 'Removed Minimal Modern & Preserved Liquid Glass, Claymorphism & Futuristic Neon',
            description:
              'Retired Minimal Modern from the active theme catalog while preserving Liquid Glass, Claymorphism, Futuristic Neon, all Classic themes, your Diamonds, Coins, buildings, and saves intact.',
          },
        ],
      },
    ],
  },
  {
    version: '2.17.0',
    badgeLabel: 'New',
    title: 'Complete Multi-Theme UI Design Systems & Theme Trials v2.17.0',
    summary:
      'Introduced four complete architectural UI design systems—Liquid Glass, Claymorphism, Futuristic Neon, and Minimal Modern—transforming typography, custom SVG icons, navigation structures, dashboards, and responsive layouts alongside live Preview, 2h/3 Days Trials, and permanent Diamond Store ownership.',
    releaseDate: 'Dec 10, 2026',
    sections: [
      {
        category: 'features',
        title: 'Four Distinct Multi-Theme UI Architectures',
        items: [
          {
            id: 'v2170-flagship-themes',
            title: 'Liquid Glass, Claymorphism, Futuristic Neon & Minimal Modern',
            description:
              'Unlocked four distinct UI design systems in the Diamond Store (150, 299, 449, and 599 Diamonds) that transform headings, monospace financial numerals, custom SVG icon strokes and glows, navigation rails, mobile docks, dashboards, modals, and 3D inspection cards.',
          },
          {
            id: 'v2170-theme-trials',
            title: '2 Hours & 3 Days Theme Trials + Live Preview Studio',
            description:
              'Added temporary 2 Hours and 3 Days theme trials verified server-side alongside instant non-destructive live previewing, active HUD countdown pills, quick-switch controls in Settings, and automatic restoration of your previous owned theme on expiry.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Adaptive Icons, Charts & Cross-Screen Consistency',
        items: [
          {
            id: 'v2170-adaptive-icons-charts',
            title: 'Theme-Adaptive Vector Icons, GDP Charts & Preserved Progress',
            description:
              'Every game icon, GDP trend chart, loading state, crate sequence, and store dialog now renders natively in your active design system across desktop and mobile while keeping all Classic themes, coins, diamonds, buildings, and existing saves 100% preserved.',
          },
        ],
      },
    ],
  },
  {
    version: '2.16.0',
    badgeLabel: 'Archive',
    title: 'Mandatory Updates, Independent Loading & Error Recovery v2.16.0',
    summary:
      'Added full-screen Mandatory Game Updates with live server version enforcement, strict per-player independent loading so players never wait on others, non-blocking background tabs and 3D city loading, and real-time loading diagnostics with step-level Retry recovery.',
    releaseDate: 'Dec 10, 2026',
    sections: [
      {
        category: 'features',
        title: 'Mandatory Game Update System & Live Version Enforcement',
        items: [
          {
            id: 'v2160-mandatory-update-lock',
            title: 'Full-Screen Mandatory Update Screen & Post-Install Verification',
            description:
              'Whenever a new release is deployed, outdated clients now display a blocking Mandatory Update screen with the latest version, What’s New highlights, Update Now progress, and automatic post-reload version verification—without Skip, Later, or Continue Anyway bypasses.',
          },
          {
            id: 'v2160-live-server-version-checks',
            title: 'Startup, Login, Mid-Session Polling & API Version Enforcement',
            description:
              'Live server-controlled version checks run on app launch, sign-in, reconnect, focus, periodic background polling, and authenticated API requests so mid-session releases immediately protect economy and save integrity until updated.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Independent Player Loading & Non-Blocking Background Sections',
        items: [
          {
            id: 'v2160-independent-essential-pipeline',
            title: 'Per-Player Essential Synchronization & Immediate Game Entry',
            description:
              'Separated essential player loading (version verification, game config, Firebase auth, single-session lock, profile, wallet, and cloud save) from all other players, allowing each player to enter gameplay the moment their own account finishes syncing.',
          },
          {
            id: 'v2160-background-loading-isolation',
            title: 'Background Loading for Leaderboards, Social, Events & 3D City',
            description:
              'Leaderboards, friends, online players, direct messages, global stats, promotional ads, events, and 3D city models now load asynchronously after entry with per-section loading indicators so nothing blocks gameplay entry.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Real-Time Loading Progress, Error Detection & Step Recovery',
        items: [
          {
            id: 'v2160-real-time-error-diagnostics',
            title: 'Live Loading Checklist, Exact Failure Codes & Targeted Step Retry',
            description:
              'Upgraded the startup screen to display genuine completed and remaining steps, surface real auth, permission-denied, network, timeout, save-sync, config, or service-worker errors with a safe Return to Login option, and retry only the failed operation while preserving synced steps and preventing duplicate writes.',
          },
        ],
      },
    ],
  },
  {
    version: '2.15.2',
    badgeLabel: 'Archive',
    title: 'Permanent Events & Rewards Anti-Repeat Protection v2.15.2',
    summary:
      'Claimed one-time Event and Reward items now lock permanently across refreshes, devices, and future events, move automatically into Persistent Claim History, keep Daily/Weekly cycles separate, and preserve 100% of existing player balances, unopened crates, subscriptions, and progress.',
    releaseDate: 'Dec 10, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Permanent One-Time Reward Locks & Anti-Repeat Enforcement',
        items: [
          {
            id: 'v2152-permanent-claim-locks',
            title: 'One-Time Rewards Never Return After Claiming',
            description:
              'Every claimed Achievement, Challenge, National Milestone, Ad Milestone, Event Crate Milestone, and 7-Day Event Subscription Finale is now verified server-side via atomic Firestore transactions using canonical reward identity keys, preventing duplicate claims, replay requests, or recycled rewards across events, devices, logouts, or reinstalls.',
          },
          {
            id: 'v2152-disappear-into-history',
            title: 'Claimed One-Time Rewards Move to Permanent Claim History',
            description:
              'Once claimed, one-time Events and Rewards items permanently disappear from available claim lists and appear inside the Persistent Claim History log with unique reward IDs, sources, categories, quantities, UTC timestamps, and transaction IDs.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Cycle Separation & Existing Player Data Protection',
        items: [
          {
            id: 'v2152-cycle-and-preservation',
            title: 'Legitimate Daily/Weekly Cycles & Zero-Reset Legacy Reconciliation',
            description:
              'Repeatable Daily Vault, Daily Quests, Weekly Strategic Missions, adaptive daily missions, and Weekly Top 3 podiums continue rotating on valid new day/week cycles without same-cycle duplicates, while historical saves, event participants, and ad claims are safely reconciled with zero resets to player coins, diamonds, Buddy Coins, subscriptions, or unopened crates.',
          },
        ],
      },
    ],
  },
  {
    version: '2.15.1',
    badgeLabel: 'Archive',
    title: 'Public Buddy Coins Display & Economy Monitoring v2.15.1',
    summary:
      'Public profiles now display Buddy Coins, with improved economy monitoring.',
    releaseDate: 'Dec 8, 2026',
    sections: [
      {
        category: 'features',
        title: 'Public Buddy Coins Profile Display & Server Sync',
        items: [
          {
            id: 'v2151-public-buddy-coins',
            title: 'Live Buddy Coins on Public Profiles & Leaderboard',
            description:
              'Public profiles now display Buddy Coins, with improved economy monitoring. Both public player profiles and the global leaderboard read the same server-confirmed Buddy Coins balance so counts remain identical and up to date.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Server-Authoritative Ledger & Anti-Cheat Audit',
        items: [
          {
            id: 'v2151-buddy-coin-audit',
            title: 'Immutable Transaction Ledger & Evidence-Based Anomaly Flagging',
            description:
              'Every Buddy Coin earn and spend transaction is now recorded server-side with previous and updated balances, source metadata, and unique transaction IDs, while suspicious increases, duplicate claims, unauthorized client edits, and impossible earning patterns are flagged for admin review without altering existing balances or player progress.',
          },
        ],
      },
    ],
  },
  {
    version: '2.15.0',
    badgeLabel: 'Archive',
    title: 'Events PTS Difficulty Rebalance & Pure-PTS Progression v2.15.0',
    summary:
      'Rebalanced the Winter Festival Events system for genuine gameplay effort: raised mission and quest difficulty across all 6 tiers, completely removed all Bonus PTS and automatic mission/quest currency drops, calibrated the 50,000-pt seasonal and Buddy Coin Week progression to 1,600 daily PTS + 10,000 quest PTS, and preserved 100% of existing player accounts, PTS, and claimed rewards.',
    releaseDate: 'Dec 8, 2026',
    sections: [
      {
        category: 'improvements',
        title: 'Challenging Events Balance & Pure Event PTS Progression',
        items: [
          {
            id: 'v2150-adaptive-difficulty-rebalance',
            title: 'Higher Mission & Quest Difficulty Across All 6 Economic Tiers',
            description:
              'Raised building expansion, upgrade delta, stockpile reserve, operating margin, employment, power grid surplus, Real GDP, and research mastery requirements from Beginner through Trillion-tier so every Event objective demands active strategic play while staying fair and achievable.',
          },
          {
            id: 'v2150-pure-pts-progression',
            title: '1,600 Daily PTS + 10,000 Quest PTS Pacing to 50,000 PTS',
            description:
              'Rebalanced the 6 adaptive daily missions to 1,600 PTS/day and the 4 multi-step adaptive quest chains to 10,000 PTS total (58,000 PTS ceiling across 30 days), pacing the 50,000-pt 7-day subscription grand milestone across ~25+ active days and tightening Buddy Coin Week Top 3 leaderboard competition.',
          },
        ],
      },
      {
        category: 'removed',
        title: 'Bonus PTS & Automatic Bonus Currency Removed',
        items: [
          {
            id: 'v2150-no-bonus-pts',
            title: 'Zero Bonus PTS, Bonus Challenges, or Automatic Currency Drops',
            description:
              'Completely removed legacy Bonus Challenges and all Bonus PTS or automatic Cash/Diamond drops on daily missions and quest steps. Event Points are now earned strictly through verified normal daily missions and defined adaptive quest objectives, while material rewards come solely from milestone 3D Crates, the 50,000-pt Grand Plan, and Weekly Top 3 placements.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Server Anti-Cheat Enforcement & Account Preservation',
        items: [
          {
            id: 'v2150-anti-cheat-and-preservation',
            title: 'Baseline Target Locking & Zero-Reset Progress Preservation',
            description:
              'Extended mandatory Accept & Lock server baseline verification to scaled Net Income and Real GDP objectives alongside building, upgrade, and stockpile deltas, preserved existing player accounts, earned PTS, claimed milestones, 3D Crates, and consumables with zero resets, and maintained Firebase Spark FREE and Vercel Hobby FREE query budgets.',
          },
        ],
      },
    ],
  },
  {
    version: '2.14.2',
    badgeLabel: 'Archive',
    title: 'Firebase Admin Init Hardening & Economy/Events 403 Fix v2.14.2',
    summary:
      'Hardened Firebase Admin SDK initialization and credential parsing on Vercel serverless routes and resolved remaining false-positive HTTP 403 blocks across /api/economy/sync-session-tick, claim-reward, claim-offline, purchase-sticker, purchase-queue-subscription, and /api/events/verify-mission.',
    releaseDate: 'Dec 8, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Firebase Admin Credentials & Progress Sync Reliability',
        items: [
          {
            id: 'v2142-firebase-admin-init-hardening',
            title: 'Stale App Replacement, BOM/PEM/JSON Repair & Token Fallback',
            description:
              'Replaced stale credential-less or wrong-project Firebase Admin app instances during warm serverless invocations, hardened BOM, space-separated PEM, and literal-newline JSON service account parsing for pakora-tab, and prevented Admin credential initialization errors from masking valid Bearer tokens as 401/403.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Economy, Rewards, Subscriptions & Events 403 Prevention',
        items: [
          {
            id: 'v2142-economy-events-403-hardening',
            title: 'False-Positive Anti-Cheat, Clock Sync & Origin Fixes',
            description:
              'Eliminated false-positive 30-minute economy restrictions triggered during /api/economy/sync-session-tick by Cabinet Decrees, Green Bonds, local upgrades between 15s cloud syncs, visibility/offline-claim timer resets, or minor OS clock skew—plus calibrated EventsTab server clock sync and quoted origin env parsing across all 6 endpoints.',
          },
        ],
      },
    ],
  },
  {
    version: '2.14.1',
    badgeLabel: 'Archive',
    title: 'Economy & Winter Event API 403 Fix, Admin SDK Diagnostics & Tab-Switch Stability v2.14.1',
    summary:
      'Fixed HTTP 403 errors affecting Economy session ticks, Daily/Weekly/Offline reward claims, Sticker Shop, Construction Queue Subscriptions, and Winter Event mission verification by guarding Firebase Admin SDK server operations with clear diagnostics and eliminating a false-positive background-mining trigger on browser tab switching.',
    releaseDate: 'Dec 8, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Economy, Shop, Offline Earnings & Winter Event 403 Resolution',
        items: [
          {
            id: 'v2141-admin-sdk-guard-and-diagnostics',
            title: 'Firebase Admin SDK Environment Diagnostics & Origin Normalization',
            description:
              'Prevented Economy, Events, Ads, and Social mutations from falling back silently to player-token REST writes when server Firebase Admin SDK credentials are missing—returning clear HTTP 503 ADMIN_NOT_CONFIGURED guidance instead of misleading 403 permission errors, while hardening JSON/PEM env parsing, project ID matching, token rejection handling, and CORS origin normalization.',
          },
          {
            id: 'v2141-tab-switch-session-tick-fix',
            title: 'Normal Tab-Switch Fix for Economy Session Sync & Event Missions',
            description:
              'Fixed a false-positive BACKGROUND_MINING_BYPASS restriction in /api/economy/sync-session-tick triggered when switching browser tabs immediately after visible tax accrual—keeping unauthenticated requests, speed-hacks, clock tampering, and active background mining blocked while unblocking legitimate reward claims, offline claims, sticker purchases, queue passes, and Winter Event mission verification.',
          },
        ],
      },
    ],
  },
  {
    version: '2.14.0',
    badgeLabel: 'Archive',
    title: 'Buddy Coin Week Top 3 Podium, Admin Ads Sync Fix & Responsive UI v2.14.0',
    summary:
      'Upgraded Weekly Leaderboard Rewards with Top 3 automated payouts (Rank #1: 10 Buddy Coins, Rank #2: 150 Diamonds, Rank #3: 500,000 Sovereign Coins) and a 3D Top 3 Podium, hardened Firebase Admin SDK Ads Progress synchronization, and fixed mobile, tablet, and desktop layouts across all tabs.',
    releaseDate: 'Dec 7, 2026',
    sections: [
      {
        category: 'features',
        title: 'Buddy Coin Week — Top 3 Leaderboard Rewards & 3D Podium',
        items: [
          {
            id: 'v2140-auto-weekly-leaderboard-entry',
            title: 'Automatic Buddy Coin Week Leaderboard Entry & Live Rank Sync',
            description:
              'Claiming any eligible Buddy Coin Week mission or quest step now automatically registers you in the active weekly leaderboard with zero manual Join buttons, instant server-verified rank & score updates across devices, unique transaction deduplication, isolated per-week historical records (blocking expired-week claims), and live standing tracking both inside and outside the Top 3.',
          },
          {
            id: 'v2140-buddy-coin-week-top3',
            title: 'Top 3 Weekly Payouts & Interactive 3D Podium (Weeks 1–4)',
            description:
              'Every 7-day cycle (Days 1–7, 8–14, 15–21, and 22–30) now awards Rank #1 with 10 Buddy Coins, Rank #2 with 150 Diamonds, and Rank #3 with 500,000 Sovereign Coins, while Ranks #4+ earn seasonal leaderboard placement only. Added an interactive 3D Top 3 Podium, rank badges, countdown timer, and Weekly Reward History with automated server-authoritative distribution and retry recovery.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Firebase Admin SDK Ads Sync & Game-Wide Responsive UI',
        items: [
          {
            id: 'v2140-admin-ads-sync-hardening',
            title: 'Resilient Server Admin SDK Initialization & Ads Progress Sync',
            description:
              'Hardened server-side Firebase Admin initialization across /api/ads/* routes with PEM newline normalization, singleton initialization locking, recovery from failed credential boots, and clear non-secret diagnostic feedback—preserving cumulative 5 / 15 / 30 milestones and 5/day player limits separately from Daily Rewards.',
          },
          {
            id: 'v2140-responsive-ui-polish',
            title: 'Mobile (360px–430px), Tablet (768px) & Desktop (1366px–1920px) Layout Fixes',
            description:
              'Fixed overflow, clipped labels, pill wrapping, wallet card alignment, Ads status/sync controls, and grid spacing across Home, Build, Economy, Leaderboards, Store, Friends, Rewards, Ads, Events, Profile, Settings, and What’s New.',
          },
        ],
      },
    ],
  },
  {
    version: '2.13.0',
    badgeLabel: 'Archive',
    title: 'Events 50,000-Pt 10-Crate Ladder & Adaptive Missions v2.13.0',
    summary:
      'Upgraded the CETY Events system with 10 distinct 3D Crates (500–40,000 pts), a final 50,000-pt choice of one 7-day subscription, 11 functional consumable inventory items, and an adaptive 6-tier mission & quest engine tuned for ~7-day completion.',
    releaseDate: 'Dec 7, 2026',
    sections: [
      {
        category: 'features',
        title: '10-Crate Milestone Ladder & 50,000-Pt Subscription Choice',
        items: [
          {
            id: 'v2130-10-crates-and-50k-sub',
            title: '10 Distinct 3D Crates (500–40,000) + 50,000-Pt 7-Day Plan',
            description:
              'Added Normal (500), Epic (1,000), Advanced (2,000), Rare (4,000), Premium (7,000), Industrial (11,000), Elite (16,000), Royal (22,000), Legendary (30,000), and Grand (40,000) 3D Crates with visible 100% drop-probability tables, server-verified RNG, and a final 50,000-pt choice between Ultimate Plan (7 Days) or Weekly Mega Queue (7 Days).',
          },
          {
            id: 'v2130-functional-event-inventory',
            title: '11 Functional Consumables & Crate Vault',
            description:
              'Added persistent Repair Kits, 2m/10m Construction Accelerators, Building Upgrade Vouchers, Research Accelerators, Supply Convoys, Production Overdrive, Civic Harmony, Tax Collection Charters, and Sovereign Stimulus Boosters—each stored in your cloud save and usable for real gameplay effects.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Adaptive 6-Tier Difficulty & Weekly Arena Separation',
        items: [
          {
            id: 'v2130-adaptive-missions-and-pacing',
            title: 'Adaptive Progression Missions & Baseline Locking (~7-Day Pace)',
            description:
              'Events missions and 4 quest chains now adapt across 6 tiers (Beginner to Trillion-tier) based on your level, Real GDP, buildings, upgrades, capacity, and net income. Delta missions lock your starting baseline upon acceptance so targets stay fair and steady toward 50,000 points.',
          },
        ],
      },
    ],
  },
  {
    version: '2.12.0',
    badgeLabel: 'Archive',
    title: 'Ads Rewards Overhaul (5/15/30) & Daily Challenge Vault v2.12.0',
    summary:
      'Updated Promotional Ads cumulative milestones to 5 ads (50 Diamonds), 15 ads (5 Buddy Coins), and 30 ads (choose one 7-day subscription), added server-authoritative reward reconciliation and hardened Firestore progress rules, and redesigned Daily Rewards with active gameplay objectives.',
    releaseDate: 'Dec 7, 2026',
    sections: [
      {
        category: 'features',
        title: 'Promotional Ads Milestones & Sync Recovery',
        items: [
          {
            id: 'v2120-ads-5-15-30-milestones',
            title: 'New 5 / 15 / 30 Cumulative Ad Milestones',
            description:
              'Replaced legacy ad milestones with cumulative server-verified rewards: 50 Diamonds at 5 verified ads, 5 Buddy Coins at 15 verified ads, and your choice of Ultimate Plan (7 Days) or Weekly Mega Queue (7 Days) at 30 verified ads, while preserving 5/day player and 50/day global limits at midnight Asia/Karachi.',
          },
          {
            id: 'v2120-ads-reconcile-and-rules',
            title: 'Firestore Progress Sync Fix & Reward Reconciliation',
            description:
              'Hardened owner-scoped Firestore rules (including bounded completion receipt queries) and added atomic /api/ads/reconcile synchronization to safely recover missed eligible milestone rewards without duplicate payouts.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Daily Rewards Challenge Redesign (Separate System)',
        items: [
          {
            id: 'v2120-daily-rewards-redesign',
            title: 'Challenge-Gated 5-Day Daily Vault & Liquid Glass UI',
            description:
              'Redesigned the Daily Rewards section with Apple Liquid Glass and Claymorphism cards, live server-synced Asia/Karachi reset clocks, and progressive national gameplay objectives across Days 1–5 so every daily tier rewards real economic progress rather than passive login clicks.',
          },
        ],
      },
    ],
  },
  {
    version: '2.11.0',
    badgeLabel: 'Archive',
    title: '30-Day Winter Festival & Seasonal Events System v2.11.0',
    summary:
      'Launched a permanent, reusable Seasonal Events System starting with the 30-Day CETY Winter Festival featuring Frost Crown & Frozen Castle cosmetics, multi-step verified Quest Chains, the Weekly 10 Buddy Coins Arena, and strict anti-cheat & inflation safeguards.',
    releaseDate: 'Dec 7, 2026',
    sections: [
      {
        category: 'features',
        title: 'Winter Festival & Seasonal Events',
        items: [
          {
            id: 'v2110-winter-festival',
            title: '30-Day Winter Festival (No Daily Login Handouts)',
            description:
              'Added a dedicated Events view with frosted alpine visuals, lightweight snowfall, server-authoritative countdown, 15 missions across 5 categories, 4 multi-step Quest Chains, Frosted Chest milestones, and the 3,000-pt Frozen Castle Grand Reward.',
          },
          {
            id: 'v2110-weekly-arena-buddy-coins',
            title: 'Weekly Leaderboard Arena (Fixed 10 Buddy Coins Prize)',
            description:
              'Separate weekly competition tracking across Weeks 1–4 (Days 1–7, 8–14, 15–21, 22–30) with deterministic earliest-score tie-breaking and a fixed 10 Buddy Coins payout per #1 weekly champion.',
          },
          {
            id: 'v2110-admin-events-studio',
            title: 'Reusable Events Engine & Economy Safety Simulator',
            description:
              'Added server-gated administrator scheduling, pre-publish inflation & budget simulation, automatic event closure, audit logs, and 30-minute temporary restriction protection against exploit or clock tampering.',
          },
        ],
      },
    ],
  },
  {
    version: '2.10.2',
    badgeLabel: 'Archive',
    title: 'Streamlined Economy Update v2.10.2',
    summary:
      'Recovery, Slowdown, and Live Citizens have been removed to simplify gameplay, focus the national economy loop, and eliminate related bugs while preserving all player accounts and progress.',
    releaseDate: 'Dec 7, 2026',
    sections: [
      {
        category: 'removed',
        title: 'Removed Gameplay Systems',
        items: [
          {
            id: 'v2102-removed-recovery-slowdown-live-citizens',
            title: 'Recovery, Slowdown & Live Citizens Removed',
            description:
              'Recovery, Slowdown, and Live Citizens have been removed to simplify gameplay and eliminate related bugs. Economic cycles now transition cleanly between Expansion, Stable, and Recession, and existing player saves migrate automatically without losing cash, gems, buildings, ranks, or subscriptions.',
          },
        ],
      },
    ],
  },
  {
    version: '2.10.1',
    badgeLabel: 'Archive',
    title: 'Security, Economy Integrity & Reliability Audit v2.10.1',
    summary:
      'Completed a repository-wide audit across server economy handlers, avatar storage, social DMs, ad claims, Firestore rules alignment, and React client synchronization without altering player balances or Medium difficulty.',
    releaseDate: 'Dec 7, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Economy & Transaction Integrity',
        items: [
          {
            id: 'v2101-txid-and-wallet-parity',
            title: 'Cross-Endpoint Transaction Validation & Buddy Claim Preservation',
            description:
              'Enforced exact operation kind and target binding on idempotent txId receipts across all economy and ad milestone endpoints, preserved wallet lastBuddyClaimDay across server updates, clamped reward leaderboard queries to match Firestore rules, and enforced economy restriction checks on boosters.',
          },
          {
            id: 'v2101-client-queue-guards',
            title: 'Concurrency Locks & Cloud Sync Fingerprint Alignment',
            description:
              'Added duplicate-click guards on rank promotions and ad milestone claims, serialized ad milestone grants through the ordered write queue, added server restriction rollback on booster rejections, and refreshed cloud sync fingerprints across milestone, mission, and achievement claims.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Social, Avatar & Interface Polish',
        items: [
          {
            id: 'v2101-avatar-social-hardening',
            title: 'Avatar Storage Alignment & Social Endpoint Safeguards',
            description:
              'Aligned server avatar routes with Firestore /avatars/{uid} and players/{uid} rules, enforced thread participant membership before marking DMs read, replaced fallback random DM IDs with cryptographic IDs, bounded burst rate-limit maps, and blocked duplicate AI ad appeals.',
          },
          {
            id: 'v2101-ui-rendering-clarity',
            title: 'TopBar Subscription Updates, Labeling & Rewards Memoization',
            description:
              'Updated TopBar memoization to re-render on charter expiration or queue pass changes, clarified the Ecosystem & Finance navigation label, and reduced unnecessary per-second daily rewards recomputations.',
          },
        ],
      },
    ],
  },
  {
    version: '2.10.0',
    badgeLabel: 'Archive',
    title: 'Real-Life Interconnected Economy Simulation v2.10.0',
    summary:
      'Transformed the economic simulation so production capacity, input shortages, power supply, supply & demand, CPI inflation & deflation, wages, purchasing power, and value-added GDP continuously drive one another across Expansion, Slowdown, and Recession cycles.',
    releaseDate: 'Dec 6, 2026',
    sections: [
      {
        category: 'features',
        title: 'Interconnected National Economy Engine',
        items: [
          {
            id: 'v210-supply-demand-prices',
            title: 'Production Utilization, Input Shortages & Supply-Demand Prices',
            description:
              'Every factory, shop, farm, utility, and civic building now operates at live capacity utilization shaped by domestic resource coverage, power grid health, workforce fill rate, and consumer purchasing power, driving gradual CPI price index inflation or deflation.',
          },
          {
            id: 'v210-real-value-added-gdp',
            title: 'Real Value-Added GDP & Economic Cycles',
            description:
              'Replaced static capital-value GDP with real output, consumption, and productivity value-added GDP capable of both Expansion and Recession cycles while preserving Rank progression, Medium balance, and all existing player accounts and saves.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Dashboards, Building Diagnostics & Reliability',
        items: [
          {
            id: 'v210-macro-ui-telemetry',
            title: 'Live Macro & Building Utilization Telemetry',
            description:
              'Added live Supply vs Demand ratio, CPI price index & inflation/deflation rate, real wages & purchasing power, capacity downtime, economic cycle reason, and per-building utilization badges across Home, Stats, and Build tabs.',
          },
          {
            id: 'v210-tab-lock-and-share',
            title: 'BroadcastChannel Tab Sync & Share Verification',
            description:
              'Added instant BroadcastChannel multi-tab conflict protection alongside localStorage locks and verified system share / clipboard completion before crediting Citizen Milestone bulletins.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Accurate Reporting & Telemetry Validation',
        items: [
          {
            id: 'v210-removed-fake-growth',
            title: 'Removed Hardcoded 8.2% Growth Fallback',
            description:
              'Replaced the static 8.2% trend fallback on the Home dashboard with real historical GDP and smoothed macroeconomic growth calculations.',
          },
        ],
      },
    ],
  },
  {
    version: '2.9.1',
    badgeLabel: 'Archive',
    title: 'Vercel Serverless Deployment & Functions Pattern Fix v2.9.1',
    summary:
      'Fixed the Vercel production build error where the catch-all "api/**/*.ts" pattern shadowed the Ads function entry in vercel.json, preserving all Ads, Economy anti-cheat, Avatar, and Update endpoints.',
    releaseDate: 'Dec 6, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Vercel Build Configuration & Serverless Asset Bundling',
        items: [
          {
            id: 'v291-vercel-functions-glob',
            title: 'Fixed vercel.json Functions Pattern Precedence for Ads Route',
            description:
              'Placed "api/ads/*.ts" ahead of the catch-all "api/**/*.ts" rule in vercel.json so Vercel first-match function resolution binds api/ads/[action].ts with firebase-applet-config.json and promotional videos instead of shadowing it under "api/**/*.ts", while keeping all economy anti-cheat, avatar, and update routes intact.',
          },
        ],
      },
    ],
  },
  {
    version: '2.9.0',
    badgeLabel: 'Archive',
    title: 'Economy Rebalance, Anti-Exploit & Citizen Social Economy v2.9.0',
    summary:
      'Delivered a complete Medium-difficulty economy rebalance with safe large-number arithmetic, halted background-tab mining, enforced exact 20% / 30m offline earnings, added 2-minute inactivity auto-save & logout, introduced server-authoritative 30-minute anti-cheat restrictions, and launched Citizen Comments & Milestone Shares.',
    releaseDate: 'Dec 5, 2026',
    sections: [
      {
        category: 'features',
        title: 'Citizen Comments & Milestone Shares National Economy',
        items: [
          {
            id: 'v290-citizen-social-economy',
            title: 'Citizen Pulse, Consumer Confidence & Engagement Modifiers',
            description:
              'Added live citizen feedback cards in Home and Policy dashboards reacting to power, inflation, taxes, jobs, and air quality, plus server-validated Endorse and Share actions with 12s cooldowns, diminishing returns, 20-minute decay, and a strictly bounded 0.90x–1.14x national productivity impact.',
          },
          {
            id: 'v290-inactivity-autosave-logout',
            title: '2-Minute Inactivity Auto-Save & Durable Logout Safeguard',
            description:
              'Detects genuine touch, click, keyboard, and gameplay interactions. After 2 consecutive minutes of inactivity, durably saves the latest progress before signing out cleanly or keeping the session intact with retry recovery if offline.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Medium Economy Balance, Offline Rules & Large-Number Safety',
        items: [
          {
            id: 'v290-medium-economy-overflow',
            title: 'Soft-Capped Multipliers & Overflow-Safe Currency Math',
            description:
              'Prevented compounding multiplier runaway, sextillion overflow, NaN propagation, and negative-cost purchases while auditing and preserving existing legitimate player balances, buildings, purchases, and unchanged subscription pricing.',
          },
          {
            id: 'v290-offline-earnings-exact',
            title: 'Exact 20% Rate & 30-Minute Offline Earnings Cap',
            description:
              'Enforced server-validated single-claim offline rewards at 20% of equivalent base online earnings capped at 30 minutes (1,800s) without bank systems or duplicate claim windows.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Background Mining Fix & 30-Minute Anti-Cheat Protection',
        items: [
          {
            id: 'v290-background-mining-anticheat',
            title: 'Background Tab Freeze & 30-Minute Server Restriction',
            description:
              'Stopped hidden-tab timers, multi-tab duplicate accumulation, and wake-time production spikes, backed by server-authoritative detection that pauses mining/claims for 30 minutes on confirmed exploit attempts while letting players view their accounts.',
          },
        ],
      },
    ],
  },
  {
    version: '2.8.1',
    badgeLabel: 'Archive',
    title: 'Ads Serverless Stability & Request Spike Fix v2.8.1',
    summary:
      'Resolved /api/ads/* Vercel runtime invocation crashes, eliminated frontend request loops and duplicate fetches on the Ads page, tightened HTTP 401/403 error differentiation, and added explicit Loading, Unavailable, and Failed catalog states.',
    releaseDate: 'Dec 3, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Serverless Cold-Start, Request Deduplication & Restriction Loop Fixes',
        items: [
          {
            id: 'v281-serverless-admin-compat',
            title: 'Fixed /api/ads/* Cold-Start Invocation Crashes & Asset Packaging',
            description:
              'Aligned Firebase Admin SDK to the CJS/Node-compatible v13 runtime with lazy dynamic imports, replaced ESM-only dirname lookups, and explicitly bundled firebase-applet-config.json and promotional video assets in Vercel serverless functions.',
          },
          {
            id: 'v281-request-spike-elimination',
            title: 'Eliminated Ads Request Spikes & Restriction Retry Loops',
            description:
              'Fixed an un-memoized restriction unlock callback that fired repeated API calls on every 1-second timer tick, added in-flight request deduplication and short cooldowns across Ads APIs, blocked auto-retries on HTTP 401/403 responses, and applied capped exponential backoff only to transient 5xx/network failures.',
          },
          {
            id: 'v281-ui-states-status-codes',
            title: 'Clear Auth/Permission Errors & Distinct Ads UI States',
            description:
              'Preserved strict HTTP 401/403/503 diagnostics without fabricating fake 0/5 progress or fake videos, removed premature 0 Published Showcases badges while loading or failed, and separated Loading, Unavailable, and Failed promotional video states.',
          },
        ],
      },
    ],
  },
  {
    version: '2.8.0',
    badgeLabel: 'Archive',
    title: 'CETY AI Promotional Videos Overhaul v2.8.0',
    summary:
      'Replaced all external Google advertising integrations with a unified, self-contained CETY AI Promotional Videos system featuring a 5-video daily player cap, shared 50-slot global daily inventory, midnight Asia/Karachi resets, permanent 5/8/15 cumulative milestone rewards, and server hardening.',
    releaseDate: 'Dec 3, 2026',
    sections: [
      {
        category: 'features',
        title: 'Unified CETY AI Promotional Videos & Fair 5/Day Limits',
        items: [
          {
            id: 'v280-unified-cety-ads',
            title: 'Single Cohesive Ads Hub & Liquid Glass Cards',
            description:
              'Unified the Ads page around original CETY AI Promotional Videos with live Today (0/5), Global Daily Pool (50/day), Cumulative progress, and Asia/Karachi reset countdown cards plus HTML5 showcase playback.',
          },
          {
            id: 'v280-five-daily-and-milestones',
            title: '5-Video Daily Cap & Permanent 5 / 8 / 15 Milestones',
            description:
              'Set the individual viewing cap to 5 verified videos per Asia/Karachi day alongside the 50-slot shared global daily pool while keeping cumulative progress permanent for +5 Buddy Coins, +50 Diamonds, and a free 7-day subscription choice.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'HTTP 500 Fixes, Sync Stability & Asia/Karachi Clock',
        items: [
          {
            id: 'v280-http500-reconciliation',
            title: 'Resilient Server Auth, Strict Error Reporting & Continuity Sync',
            description:
              'Hardened /api/ads/* routes with guaranteed JSON error envelopes, improved Firebase Admin PEM key parsing and config diagnostics, preserved legacy daily records without resetting player saves or fabricating 0/5 fallback progress on real server errors.',
          },
          {
            id: 'v280-sync-loop-countdown',
            title: 'Eliminated Infinite Sync Loops & Fixed Live PKT Countdown',
            description:
              'Stabilized React fetch lifecycles with request cancellation, unmount release, and an isolated 1-second Asia/Karachi countdown timer so Syncing... resolves cleanly and resets display live server time.',
          },
        ],
      },
      {
        category: 'removed',
        title: 'Complete Google Advertising Removal',
        items: [
          {
            id: 'v280-google-ads-removed',
            title: 'Removed AdSense, GAM, AdMob & SSV Webhooks',
            description:
              'Removed all Google AdSense scripts and meta tags, Google Ad Manager slots, ads.txt routing, and legacy advertiser webhook endpoints across client, server, legal disclosures, and build configuration.',
          },
        ],
      },
    ],
  },
  {
    version: '2.7.0',
    badgeLabel: 'Archive',
    title: 'Futuristic Low-Poly 3D City v2.7.0',
    summary:
      'Redesigned all 227 3D buildings, roads, crosswalks, waterfront harbor, emerald parks, low-poly trees, and perimeter hills into a sunlit Futuristic Low-Poly Style No. 11 metropolis with 5-stage visual upgrade progression across Levels 1–50 while preserving all player data and game balance.',
    releaseDate: 'Dec 3, 2026',
    sections: [
      {
        category: 'features',
        title: 'Futuristic Low-Poly 3D City & 5-Stage Upgrade Visuals',
        items: [
          {
            id: 'v270-lowpoly-architecture',
            title: 'Identity-Preserving Low-Poly Models Across All 227 Buildings',
            description:
              'Converted every industrial plant, hospital, school, shopping center, transit station, power plant, airport, seaport, and skyscraper to clean geometric Style No. 11 low-poly architecture with clear silhouettes.',
          },
          {
            id: 'v270-five-stage-upgrades',
            title: '5-Stage Visual Upgrade Progression (Lv 1–50)',
            description:
              'Upgrading buildings now unlocks visible structural expansions across 5 stages (Lv 1, Lv 2, Lv 3–10, Lv 11–30, Lv 31–50) such as extra bays, wings, chimneys, canopies, solar arrays, and rooftop helipads while persisting across saves.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Environment, Roads & Rendering Performance',
        items: [
          {
            id: 'v270-city-environment',
            title: 'Daylight Sky, Intersections, Parks & Low-Poly Horizon',
            description:
              'Added flicker-free road intersections and zebra crosswalks, an emerald park fountain, two species of low-poly trees, coastal bay harbor ships, northern highway tunnel, and faceted green mountain hills.',
          },
          {
            id: 'v270-perf-lod-instancing',
            title: 'Merged Geometry, 2-Level LOD & Instanced Vacant Plots',
            description:
              'Consolidated per-building materials with BufferGeometry merging, 2-level Level-of-Detail switching, and instanced vacant survey pads and vehicles for smooth desktop and mobile performance.',
          },
        ],
      },
    ],
  },
  {
    version: '2.6.6',
    badgeLabel: 'Archive',
    title: 'CETY AI Promotional Videos System v2.6.6',
    summary:
      'Added the server-authoritative CETY AI Promotional Videos section inside Ads (strictly separate from Google Ads) with a shared 50-slot daily global cap, 15-per-player daily cap resetting at midnight Asia/Karachi, cumulative milestone sync, 2-stage video validation, and anti-abuse safeguards.',
    releaseDate: 'Dec 3, 2026',
    sections: [
      {
        category: 'features',
        title: 'Original CETY AI Promotional Videos & Fair Daily Limits',
        items: [
          {
            id: 'v266-ai-promo-section',
            title: 'Dedicated CETY AI Promotional Videos Library & Player',
            description:
              'Added a separate CETY AI Promotional Videos section on the Ads page labeled Original CETY Promotional Videos, featuring validated showcase cards, non-blank HTML5 playback with loading/error/offline recovery, and an unavailable fallback notice whenever no validated videos are published.',
          },
          {
            id: 'v266-global-personal-limits',
            title: '50 Global Daily Slots, 15/Player Cap & Midnight PKT Reset',
            description:
              'Enforced server-atomic reservations capped at 50 shared global completions per Asia/Karachi day alongside the 15/day individual limit, releasing abandoned or failed slots automatically and syncing verified completions with existing 5/8/15 cumulative ad milestones.',
          },
          {
            id: 'v266-admin-validation-safeguard',
            title: 'Two-Stage Video Validation & 30-Minute Anti-Abuse Restriction',
            description:
              'Added protected Admin Video Management requiring server asset checks plus real browser playback verification before publishing, and implemented a server-enforced 30-minute Temporary Access Restriction (with countdown and appeal logging) strictly for repeated automated tampering.',
          },
        ],
      },
    ],
  },
  {
    version: '2.6.5',
    badgeLabel: 'Archive',
    title: 'Profile Photo Rules & Sync Fix v2.6.5',
    summary:
      'Fixed Firestore security rules blocking profile photo saves and removals by allowing avatarVer metadata updates on player profiles alongside dedicated /avatars/{uid} writes, keeping custom photos synced across all screens and page refreshes.',
    releaseDate: 'Dec 2, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Profile Photo Save, Removal & Cross-Account Sync Fixes',
        items: [
          {
            id: 'v265-avatar-batch-rules',
            title: 'Fixed Firestore Permission-Denied Error on Profile Photo Save & Remove',
            description:
              'Updated Firestore rules on players/{uid} and /avatars/{uid} to permit owner-only avatarUrl and avatarVer updates without requiring lastSeen and allow owner avatar deletions, resolving atomic batch rejections when saving or clearing profile photos.',
          },
          {
            id: 'v265-avatar-sync-persistence',
            title: 'Persistent Profile Photos Across Refreshes & Screens',
            description:
              'Preserved saved profile photos across cloud syncs, page refreshes, Leaderboard, Friends, Direct Messages, Gifting, Notifications, and Profile Previews, and updated batch error logging to report both affected paths accurately.',
          },
        ],
      },
    ],
  },
  {
    version: '2.6.4',
    badgeLabel: 'Archive',
    title: 'Economy Audit & MEDIUM Balance Update v2.6.4',
    summary:
      'Fixed 20% offline earnings delivery and 8-hour cap recovery, corrected tax pool and Real GDP calculations, resolved leaderboard rank checks, and rebalanced buildings, upgrades, technologies, and ranks to MEDIUM difficulty.',
    releaseDate: 'Dec 2, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Offline Earnings, Tax & Sync Fixes',
        items: [
          {
            id: 'v264-offline-earnings',
            title: '20% Offline Earnings Formula & 8-Hour Recovery Fix',
            description:
              'Fixed offline earnings calculation and cloud clock-skew handling so eligible players always receive exactly 20% of their legitimate online production for away periods over 60 seconds up to 8 hours (28,800s), credited directly to Coins without duplicate claims or temp-booster inflation.',
          },
          {
            id: 'v264-tax-gdp-sync',
            title: 'Tax Pool Persistence, Real GDP & UI Sync Fixes',
            description:
              'Prevented already-collected tax pools from resurrecting across cloud sync conflicts, removed treasury cash hoarding and cash gift inflation from Real GDP, resolved live leaderboard rank queries on server reward claims, and refreshed Build tab pricing when tech upgrades complete.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'MEDIUM Difficulty Economy Rebalance',
        items: [
          {
            id: 'v264-buildings-upgrades',
            title: 'Zero-Building Baseline, Buffed Civic Buildings & Smooth Lv 1–50 Upgrades',
            description:
              'Removed free passive income at 0 buildings, buffed residential, hospitals, schools, and civic services income, and smoothed Level 1–50 building upgrade costs into a predictable monotonic curve without sudden tier jumps.',
          },
          {
            id: 'v264-tech-ranks-subs',
            title: 'Balanced 101 Technologies, Ranks 1–25 & Unchanged Passes',
            description:
              'Rebalanced stacked tech bonus caps and progressive rank gates across all 101 technologies to MEDIUM difficulty, and recalibrated Rank 2–25 GDP targets to match production-based Real GDP while keeping every Rank cost, Buddy Coin pass (2 / 5 / 12), and Diamond Queue Pass (25 / 150 / 350) unchanged.',
          },
        ],
      },
    ],
  },
  {
    version: '2.6.3',
    badgeLabel: 'Archive',
    title: 'Patch Update v2.6.3',
    summary:
      'Added a detailed public About page, expanded the Privacy Policy for Firebase and Google AdSense transparency, verified ads.txt delivery, and polished public pages for mobile and desktop.',
    releaseDate: 'Dec 1, 2026',
    sections: [
      {
        category: 'features',
        title: 'Public Information & Transparency Updates',
        items: [
          {
            id: 'v263-about-page',
            title: 'Detailed Public About Page (/about)',
            description:
              'Added a complete public About page explaining the macroeconomic simulation concept, 227 buildings, governance, supply chains, progression, and multiplayer/offline play, linked directly from the homepage footer and navigation.',
          },
          {
            id: 'v263-privacy-policy',
            title: 'Comprehensive Privacy Policy (/privacy)',
            description:
              'Expanded the Privacy Policy to cover account authentication, cloud and offline saves, browser storage, Firebase services, Google AdSense/Ad Manager cookies, personalized/non-personalized ad choices, retention, deletion requests, security, and children’s privacy.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'ads.txt & Responsive Public Layout Fixes',
        items: [
          {
            id: 'v263-adstxt-public-layout',
            title: 'ads.txt Verification & Mobile/Desktop Public Page Layout',
            description:
              'Verified plain-text /ads.txt serving (google.com, pub-1701797351086956, DIRECT, f08c47fec0942fa0) outside SPA rewrites, fixed desktop left-offset alignment on standalone public pages, and tightened mobile wrapping and footer links.',
          },
        ],
      },
    ],
  },
  {
    version: '2.6.2',
    badgeLabel: 'Archive',
    title: 'Patch Update v2.6.2',
    summary:
      'Repaired /api/* Vercel serverless execution, configured Google AdSense site verification and static ads.txt/robots.txt serving, and fixed Ads page layout and status clarity.',
    releaseDate: 'Dec 1, 2026',
    sections: [
      {
        category: 'features',
        title: 'Dedicated Ads & Transparency Pages',
        items: [
          {
            id: 'v262-adsense-site-config',
            title: 'AdSense Verification, ads.txt & Crawler Readiness',
            description:
              'Added global Google AdSense script and account meta verification tags alongside static /ads.txt and /robots.txt serving outside the SPA fallback rewrite.',
          },
          {
            id: 'v262-legal-pages',
            title: 'Standalone Privacy, Terms, Advertising Disclosure & Contact Pages',
            description:
              'Direct routes (/privacy, /terms, /advertising-disclosure, /contact) are available without login so players and site reviewers can inspect disclosure policies anytime.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'API & Ads Page Fixes',
        items: [
          {
            id: 'v262-esm-api-fix',
            title: 'Fixed Vercel /api/* HTTP 500 Serverless Startup Crash',
            description:
              'Added explicit NodeNext .js ESM extensions across all /api/* functions and shared server modules, resolving FUNCTION_INVOCATION_FAILED crashes on /api/ads/progress and related endpoints.',
          },
          {
            id: 'v262-ads-ui-polish',
            title: 'Ads Page Spacing, Status Grid & Mobile Layout Fixes',
            description:
              'Separated the Refresh button from CTA controls, replaced concatenated readiness chips with a 4-item status grid, added Retry/loading banners, and fixed milestone copy wrapping on narrow mobile screens.',
          },
        ],
      },
      {
        category: 'notices',
        title: 'Important Status Notices',
        items: [
          {
            id: 'v262-verification-notice',
            title: 'Rewarded Ad Verification Remains Fail-Closed',
            description:
              'Browser-side GPT callbacks cannot be trusted for milestone progression; rewarded ad watching stays safely disabled until Google Ad Manager inventory and cryptographic server-side verification are enabled.',
          },
          {
            id: 'v262-adsense-review-notice',
            title: 'Google AdSense Review Still Required',
            description:
              'Website verification tags and ads.txt are ready to deploy; Google AdSense site review, ads.txt crawl detection, and ad-serving approval depend on Google after production deployment.',
          },
        ],
      },
    ],
  },
  {
    version: '2.6.1',
    badgeLabel: 'Archive',
    title: 'Patch Update v2.6.1',
    summary:
      'Players are now redirected immediately to the Login / Welcome screen after signing out, with previous account views cleared cleanly.',
    releaseDate: 'Dec 1, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Bug Fixes',
        items: [
          {
            id: 'v261-logout-behaviour',
            title: 'Fixed Logout Behaviour',
            description:
              'Signing out now cleanly stops active account data listeners and clears your previous session in memory without touching any saved game progress.',
          },
          {
            id: 'v261-logout-redirect',
            title: 'Immediate Redirect to Login / Welcome Page',
            description:
              'After clicking Logout or Sign out, players are immediately taken to the Login / Welcome page with no extra Sign In click required, and stay there across page refreshes or reopening the installed app.',
          },
          {
            id: 'v261-stale-ui-cleanup',
            title: 'Fixed Stale Authenticated UI After Logout',
            description:
              'Removed leftover dashboard screens, profile popups, and open Direct Message views immediately on logout so the next player sees only their own account data.',
          },
        ],
      },
    ],
  },
  {
    version: '2.6',
    badgeLabel: 'Archive',
    title: 'Automatic Game Updates v2.6',
    summary:
      'Receive automatic system update notifications on supported Android devices and Windows PCs whenever a new production release goes live.',
    releaseDate: 'Dec 1, 2026',
    sections: [
      {
        category: 'features',
        title: 'Automatic Update Notifications (Android & Windows)',
        items: [
          {
            id: 'v26-push-alerts',
            title: 'Production Release Push Notifications',
            description:
              'Opt in from Settings on supported Android browsers/PWAs and Windows Chrome/Edge/PWAs to receive a system notification when a new production update launches.',
          },
          {
            id: 'v26-update-actions',
            title: 'Update Now & Later Actions',
            description:
              'Tap Update Now to safely apply the latest release without interrupting active saves, or tap Later to dismiss the alert and keep an in-app update indicator ready.',
          },
          {
            id: 'v26-whatsnew-launch',
            title: "Automatic What's New Launch After Updating",
            description:
              "Opening an activated update automatically brings you straight to What's New once per release so you can review every new feature and fix.",
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Reliability & Free-Tier Efficiency',
        items: [
          {
            id: 'v26-inapp-fallback',
            title: 'In-App Update Banner & Safe Fallback',
            description:
              'If browser push permission is unavailable or declined, the in-app update banner keeps new releases easy to install with one tap and zero repeated permission prompts.',
          },
          {
            id: 'v26-free-quotas',
            title: 'Duplicate-Free Release Delivery',
            description:
              'Only successful production releases trigger a single announcement per version while preserving all accounts, cloud saves, and player progress.',
          },
        ],
      },
    ],
  },
  {
    version: '2.5',
    badgeLabel: 'Archive',
    title: 'Universal PWA v2.5 (Android & Windows)',
    summary: 'Install Country Economy Tycoon on Android devices and Windows 10/11 PCs with safe non-blocking app updates and clear offline status feedback.',
    releaseDate: 'Dec 1, 2026',
    sections: [
      {
        category: 'features',
        title: 'Android & Windows App Installation',
        items: [
          {
            id: 'v25-universal-install',
            title: 'One Install App Setting for Android & Windows',
            description:
              'Added a universal Install App option in Settings on Android and Windows browsers with live install state detection, native install prompts where supported, and concise browser setup steps.',
          },
          {
            id: 'v25-nonblocking-updates',
            title: 'Safe Non-Blocking App Updates',
            description:
              'New releases show a dismissible update banner that waits for active cloud saves, purchases, claims, and photo uploads to finish before refreshing.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Offline Shell & Storage Reliability',
        items: [
          {
            id: 'v25-offline-clarity',
            title: 'Static Shell Caching & Offline Connection Notice',
            description:
              'Caches static app assets for faster launches while keeping authentication and live economy APIs network-only, paired with a clear offline notice when internet is disconnected.',
          },
          {
            id: 'v25-preserved-accounts',
            title: 'Full Account, Progress & Profile Photo Preservation',
            description:
              'Installed apps share the exact same Firebase accounts, cloud saves, wallets, friends, Buddy Streaks, and Firestore WebP profile photos with zero billing changes.',
          },
        ],
      },
    ],
  },
  {
    version: '2.4',
    badgeLabel: 'Archive',
    title: 'Patch Update v2.4',
    summary: 'Mobile responsiveness and UI polish patch for the Buddy Streaks & Buddy Coins card and the Profile Photo upload and crop modal.',
    releaseDate: 'Nov 30, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'UI & Mobile Fixes',
        items: [
          {
            id: 'v24-buddy-streaks-card',
            title: 'Buddy Streaks & Buddy Coins Responsive Card',
            description:
              'Separated the icon, full-width description copy, and status badges into distinct rows so text wraps naturally without squeezing or badge overlap on narrow mobile screens.',
          },
          {
            id: 'v24-profile-photo-modal',
            title: 'Profile Photo Modal Mobile Layout & Upload Stages',
            description:
              'Centered and sized the circular crop preview cleanly within mobile safe areas, aligned controls and action buttons without clipping, and separated real upload progress from the profile saving stage with duplicate-upload protection.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Reliability',
        items: [
          {
            id: 'v24-upload-safety',
            title: 'Safer Photo Cancellation & Error Handling',
            description:
              'Added safe cancellation for in-progress uploads, clear success and error messages, and guaranteed preservation of the existing profile photo if an upload or save fails.',
          },
        ],
      },
    ],
  },
  {
    version: '2.3.1',
    badgeLabel: 'Archive',
    title: 'Patch Update v2.3.1',
    summary: 'Reliability and performance maintenance patch for friend requests, live profile photo sync, unread DM/bell badges, peer listeners, and mobile scrolling.',
    releaseDate: 'Nov 30, 2026',
    sections: [
      {
        category: 'fixes',
        title: 'Bug Fixes',
        items: [
          {
            id: 'v231-friend-readd',
            title: 'Friend Request Re-Send After Unfriend',
            description:
              'Fixed permission-denied errors when re-sending friend requests after unfriending or across reversed sender directions on shared pair requests.',
          },
          {
            id: 'v231-avatar-live-sync',
            title: 'Live Profile Photos & Own Profile Stats Sync',
            description:
              'Prevented stale message/notification snapshot URLs from overwriting live avatars, prioritized real-time peer listeners over periodic leaderboard snapshots, and synced live GDP, balance, rank, and building counts when opening your own profile.',
          },
          {
            id: 'v231-dm-unread-bell',
            title: 'Unread DM Count & Notification Bell Sync',
            description:
              'Excluded blocked players from unread DM badge counts, added in-flight read-receipt deduplication, and synced DM notification bell items as read when opening a conversation.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Performance & Mobile Stability',
        items: [
          {
            id: 'v231-peer-listeners',
            title: 'Stable Social Peer Listeners',
            description:
              'Decoupled focused profile and DM peer listeners from the persistent social pool so opening a player profile or chat no longer restarts all active peer listeners.',
          },
          {
            id: 'v231-mobile-scroll',
            title: 'Smoother Mobile Scrolling & Sticky Layouts',
            description:
              'Replaced body horizontal overflow trapping with clip overflow, added touch scroll containment and dvh bounds to modals and DM lists, and reduced unnecessary reward summary recalculations.',
          },
        ],
      },
    ],
  },
  {
    version: '2.3',
    badgeLabel: 'Archive',
    title: 'Game Update v2.3',
    summary: 'Free-tier Spark realtime Friends & Chat, Firebase Storage avatar uploads with cross-account live sync, top-center NEW MESSAGE! DM popups, and responsive performance upgrades.',
    releaseDate: 'Nov 30, 2026',
    sections: [
      {
        category: 'features',
        title: 'Multiplayer, Chat & Notifications',
        items: [
          {
            id: 'v23-spark-multiplayer',
            title: 'Free-Tier Realtime Friends, Requests & Private DMs',
            description:
              'Friends management, mutual Buddy Streaks (+1 Buddy Coin daily cap), blocking, reporting, and 1:1 Direct Messaging run directly over Firebase Auth and Firestore transactions without requiring paid backend plans.',
          },
          {
            id: 'v23-new-message-popup',
            title: 'Top-Center NEW MESSAGE! Live Alert Popup',
            description:
              'Incoming DMs slide down in a glowing top-center alert banner showing the sender photo, message preview, grouped unread count, 5-second auto-dismiss, and a one-tap VIEW button to jump straight into chat.',
          },
          {
            id: 'v23-dm-ux',
            title: 'DM Read Receipts, Pagination & Emoji Quick-Picker',
            description:
              'Private chats now include recipient read receipts, calibrated Online / Last Seen indicators, quick emoji reactions, and Load Older Messages cursor pagination.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Profile Sync & Performance',
        items: [
          {
            id: 'v23-storage-avatars',
            title: 'Firebase Storage Avatars & Live Cross-Account Sync',
            description:
              'Cropped 256×256 WebP/JPEG profile pictures upload to Firebase Storage with a progress bar, strict owner-only upload/delete rules, and live peer profile listeners across Leaderboards, Friends, Requests, DMs, Gifting, and Notifications.',
          },
          {
            id: 'v23-presence-perf',
            title: 'Calibrated Presence & Faster UI Updates',
            description:
              'Live peer listeners synchronize username, avatar, and Last Seen status without reloads, while strict memoization prevents unnecessary chat and dashboard re-renders.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Confirmed Bug Fixes',
        items: [
          {
            id: 'v23-avatar-visibility-fix',
            title: 'Cross-Player Avatar & Removed Photo Cache Fix',
            description:
              'Resolved stale local and embedded avatar snapshots shadowing updated or removed player photos across Friends, DMs, Profile modals, Notifications, and Gift tables.',
          },
          {
            id: 'v23-friend-dm-guards',
            title: 'Block, Request Transitions & /api/* JSON Hardening',
            description:
              'Hardened Firestore security rules for friend request states, mutual block guards, recipient-only DM read receipts, and clean /api/* JSON error responses.',
          },
        ],
      },
    ],
  },
  {
    version: '2.2',
    badgeLabel: 'Archive',
    title: 'Game Update v2.2',
    summary: 'Vercel serverless API repair, global multiplayer profile photo sync, persistent zero-reload 3D city rendering, and Friend/DM responsiveness upgrades.',
    releaseDate: 'Nov 30, 2026',
    sections: [
      {
        category: 'features',
        title: 'Serverless Multiplayer Architecture',
        items: [
          {
            id: 'v22-vercel-api',
            title: 'Full /api/* Serverless Endpoint Coverage',
            description:
              'Added native Vercel serverless functions for Friend Requests, Direct Messages, Buddy Streaks, Rank Promotions, Shop Purchases, Rewards, and Avatars so requests always return authoritative JSON.',
          },
          {
            id: 'v22-multiplayer-avatars',
            title: 'Cross-Player Profile Picture Synchronization',
            description:
              'Profile photos now sync authoritatively with public player profiles and load consistently across Leaderboards, Friends, Requests, Search, DMs, Notifications, and Gifting.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Performance & Responsiveness',
        items: [
          {
            id: 'v22-webgl-portal',
            title: 'Persistent 3D City Stage Across Tabs',
            description:
              'Preserved a single persistent 3D WebGL stage across Home and Buildings navigation without destroying or rebuilding the 3D scene between tabs.',
          },
          {
            id: 'v22-memo-engine',
            title: 'Lag-Free Simulation & Dashboard Rendering',
            description:
              'Eliminated redundant 1Hz component re-renders across Home, 3D Hero, and Economy tabs while fixing Governance subtab switching.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Critical Fixes',
        items: [
          {
            id: 'v22-dm-threads',
            title: 'DM Thread Identity & Avatar Fallback Repair',
            description:
              'Enriched Direct Message thread headers with real player names, flags, and photos, and ensured deleted or broken photos recover cleanly to the default emblem.',
          },
        ],
      },
    ],
  },
  {
    version: '2.1.0',
    badgeLabel: 'Archive',
    title: 'Game Update v2.1',
    summary: 'Buddy Coin Premium Benefits, Diamond Construction Queue expansions, Friends & Buddy Streaks, Private DMs, Recommended Buildings, and game-wide avatar & level fixes.',
    releaseDate: 'Nov 30, 2026',
    sections: [
      {
        category: 'features',
        title: 'New Features',
        items: [
          {
            id: 'v21-buddy-coins',
            title: 'Buddy Coins & Premium Benefits (2 / 5 / 12 Buddy Coins)',
            description:
              'Earn +1 Buddy Coin per day through mutual Friends Buddy Streak messaging and unlock Basic (2), Pro (5), and Ultimate (12) Premium Benefits with a Weekly 15% OFF Ultimate Flash Deal.',
          },
          {
            id: 'v21-queue-subs',
            title: 'Construction Queue Subscriptions in Diamonds',
            description:
              'Expand active construction slots with 2 Hours (+2 slots · 25 Diamonds), 3 Days (+5 slots · 150 Diamonds), or Weekly (+15 slots · 350 Diamonds). Active builds finish safely even after expiry.',
          },
          {
            id: 'v21-friends-streaks',
            title: 'Friends, Buddy Streaks, Private DMs & Interactive Toasts',
            description:
              'Search nations by username, manage friend requests and blocks, build daily Buddy Streaks in Private DMs, and jump straight into conversations from Discord-style popups.',
          },
          {
            id: 'v21-rec-buildings',
            title: 'Recommended Buildings Analyzer (6 Smart Categories)',
            description:
              'Explore Most Profitable, Best ROI, Best for Beginners, Best Long-Term Investment, Affordable Buildings, and Highest Income Potential powered by live national economics.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Improvements',
        items: [
          {
            id: 'v21-level-xp',
            title: 'Consistent Bounded Player Level & XP Curve',
            description:
              'Unified logarithmic & milestone progression across Home, Profile, and Leaderboard so levels and next-level XP progress stay balanced.',
          },
          {
            id: 'v21-no-global-chat',
            title: 'Focused Private Social Experience',
            description:
              'Replaced Global Chat with dedicated Friends, Buddy Streaks, and private friend-only Direct Messages.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Bug Fixes',
        items: [
          {
            id: 'v21-avatar-fix',
            title: 'Game-Wide Profile Picture & Live View Sync',
            description:
              'Fixed Live View and Diamond Store avatars displaying country flags instead of player profile photos, and synchronized avatar updates across all screens.',
          },
        ],
      },
    ],
  },
  {
    version: '2.0.0',
    badgeLabel: 'Archive',
    title: 'Game Update v2.0',
    summary: 'Complete light commercial UI/UX redesign, custom profile photo cropper, and revamped analytics & plans.',
    releaseDate: 'Nov 30, 2026',
    sections: [
      {
        category: 'features',
        title: 'New Features',
        items: [
          {
            id: 'feat-redesign',
            title: 'Unified Mobile & Desktop Interface',
            description:
              'Redesigned every core view with clean pastel cards, desktop sidebar navigation, mobile bottom dock with More drawer, and live Home GDP & Economic Growth overview.',
          },
          {
            id: 'feat-avatar',
            title: 'Custom Player Profile Photo & Circular Cropper',
            description:
              'Upload JPG, PNG, or WEBP portraits with interactive zoom and drag-to-pan circular cropping, synced across your top bar, leaderboard podium, chat, and settings.',
          },
          {
            id: 'feat-subs',
            title: 'Updated Subscription Plans (5M / 300M / 1B)',
            description:
              'Refreshed Basic Plan (5M · 2 Hours), Pro Plan (300M · 3 Days), and Ultimate Plan (1B · 7 Days) comparison cards inside the Diamond Store & Subscription hub.',
          },
          {
            id: 'feat-changelog',
            title: "What's New & Update Information Tracker",
            description:
              'Explore structured release highlights anytime from Home or Settings, with automatic unread indicator tracking.',
          },
        ],
      },
      {
        category: 'improvements',
        title: 'Improvements',
        items: [
          {
            id: 'imp-motion',
            title: 'Consistent Vector Icons & Motion System',
            description:
              'Unified rounded SVG vector icons with subtle tap, pulse, hover elevation, and reduced-motion accessibility support across all tabs.',
          },
          {
            id: 'imp-econ',
            title: 'Economy Overview & Growth Ring',
            description:
              'Added clear 2x2 Income, Expenses, Trade, and Profit telemetry cards alongside the Economic Growth ring indicator.',
          },
        ],
      },
      {
        category: 'fixes',
        title: 'Bug Fixes',
        items: [
          {
            id: 'fix-sub-labels',
            title: 'Subscription Price Copy Sync',
            description:
              'Aligned all subscription plan labels and checkout confirmation dialogs directly with authoritative game constants.',
          },
          {
            id: 'fix-avatar-layout',
            title: 'Clean Avatar & Cosmetic Composition',
            description:
              'Improved circular profile rendering with neat country badges and cosmetic frame clipping on mobile and desktop.',
          },
        ],
      },
    ],
  },
  {
    version: '1.6.0',
    badgeLabel: 'Archive',
    title: 'National Ecosystem v1.6',
    summary: 'Resource supply chains, sovereign bonds, international diplomacy treaties, and multi-stage mega projects.',
    releaseDate: 'Nov 14, 2026',
    sections: [
      {
        category: 'features',
        title: 'Ecosystem Highlights',
        items: [
          {
            id: 'v16-chains',
            title: '5 Industrial Production Chains & 22 Resources',
            description:
              'Full resource production, storage capacity, and bilateral trade routes across your national economy.',
          },
          {
            id: 'v16-bonds',
            title: 'Sovereign Bonds & Diplomacy',
            description:
              'Borrow against treasury headroom, send diplomatic envoys, and ratify bilateral trade treaties.',
          },
        ],
      },
    ],
  },
] as const;

export function getLatestChangelogEntry(): ChangelogEntry {
  return CHANGELOG_ENTRIES[0];
}

export function hasUnreadChangelog(viewedVersion: string | undefined | null): boolean {
  const latest = getLatestChangelogEntry().version;
  return String(viewedVersion || '').trim() !== latest;
}

export function getViewedChangelogStorageKey(uid: string | null | undefined): string {
  return `cet_changelog_viewed_${uid && uid.trim() ? uid.trim() : 'offline'}`;
}

export function readLocalViewedChangelogVersion(uid: string | null | undefined): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(getViewedChangelogStorageKey(uid)) || '';
  } catch {
    return '';
  }
}

export function writeLocalViewedChangelogVersion(
  uid: string | null | undefined,
  version: string = CURRENT_APP_VERSION,
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(getViewedChangelogStorageKey(uid), version);
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveViewedChangelogVersion(
  stateVersion: string | undefined | null,
  uid: string | null | undefined,
): string {
  if (stateVersion && stateVersion.trim() === CURRENT_APP_VERSION) {
    return CURRENT_APP_VERSION;
  }
  const local = readLocalViewedChangelogVersion(uid);
  if (local && local.trim() === CURRENT_APP_VERSION) {
    return CURRENT_APP_VERSION;
  }
  return (stateVersion || local || '').trim();
}
