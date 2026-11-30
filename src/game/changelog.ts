export interface ChangelogSection {
  category: 'features' | 'improvements' | 'fixes';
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

export const CURRENT_APP_VERSION = '2.2';

export const CHANGELOG_ENTRIES: readonly ChangelogEntry[] = [
  {
    version: '2.2',
    badgeLabel: 'New',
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
