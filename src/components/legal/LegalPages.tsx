import React from 'react';
import {
  GAME_TITLE,
  SITE_CANONICAL_ORIGIN,
  getConfiguredAdsContactEmail,
} from '../../ads/adsConfig';
import {
  ArrowLeft,
  Building2,
  Cloud,
  FileText,
  Info,
  Landmark,
  Mail,
  ShieldCheck,
  TrendingUp,
  Trophy,
  Users,
} from '../GameIcons';

export type LegalDocId = 'about' | 'privacy' | 'terms' | 'advertising-disclosure' | 'contact';

export const PRIVACY_EFFECTIVE_DATE = 'December 1, 2026';

export function parseLegalRouteFromPath(pathname: string): LegalDocId | null {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  switch (normalized) {
    case '/about':
    case '/about-us':
      return 'about';
    case '/privacy':
    case '/privacy-policy':
      return 'privacy';
    case '/terms':
    case '/terms-of-service':
      return 'terms';
    case '/contact':
    case '/contact-us':
      return 'contact';
    case '/advertising-disclosure':
    case '/ads-disclosure':
      return 'advertising-disclosure';
    default:
      return null;
  }
}

export function pathForLegalDoc(docId: LegalDocId): string {
  switch (docId) {
    case 'about':
      return '/about';
    case 'privacy':
      return '/privacy';
    case 'terms':
      return '/terms';
    case 'contact':
      return '/contact';
    case 'advertising-disclosure':
      return '/advertising-disclosure';
  }
}

export function titleForLegalDoc(docId: LegalDocId): string {
  switch (docId) {
    case 'about':
      return `About — ${GAME_TITLE}`;
    case 'privacy':
      return `Privacy Policy — ${GAME_TITLE}`;
    case 'terms':
      return `Terms of Service — ${GAME_TITLE}`;
    case 'advertising-disclosure':
      return `Advertising Disclosure — ${GAME_TITLE}`;
    case 'contact':
      return `Contact — ${GAME_TITLE}`;
  }
}

interface LegalPageViewProps {
  docId: LegalDocId;
  onSelectDoc: (docId: LegalDocId) => void;
  onBack: () => void;
  standalone?: boolean;
}

const LEGAL_TABS: Array<{ id: LegalDocId; label: string }> = [
  { id: 'about', label: 'About' },
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'terms', label: 'Terms of Service' },
  { id: 'advertising-disclosure', label: 'Advertising Disclosure' },
  { id: 'contact', label: 'Contact' },
];

export const LegalPageView: React.FC<LegalPageViewProps> = ({
  docId,
  onSelectDoc,
  onBack,
  standalone = false,
}) => {
  const contactEmail = getConfiguredAdsContactEmail();

  const handleLinkNav = (
    e: React.MouseEvent<HTMLAnchorElement>,
    target: LegalDocId | 'home',
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    if (target === 'home') {
      onBack();
    } else {
      onSelectDoc(target);
    }
  };

  return (
    <div className={standalone ? 'legal-standalone-shell' : 'legal-modal-inner'}>
      <header className="legal-header">
        <button
          type="button"
          className="ref-back-btn"
          aria-label="Back to homepage"
          onClick={onBack}
        >
          <ArrowLeft size={16} />
        </button>
        <div className="legal-header-copy">
          <b>{GAME_TITLE}</b>
          <small>{SITE_CANONICAL_ORIGIN}</small>
        </div>
        <a
          href="/"
          className="legal-home-link"
          onClick={(e) => handleLinkNav(e, 'home')}
        >
          Homepage
        </a>
      </header>

      <nav className="legal-nav-pills" role="tablist" aria-label="Public information pages">
        {LEGAL_TABS.map((t) => (
          <a
            key={t.id}
            href={pathForLegalDoc(t.id)}
            role="tab"
            aria-selected={docId === t.id}
            className={`ref-pill-tab legal-nav-link${docId === t.id ? ' on' : ''}`}
            onClick={(e) => handleLinkNav(e, t.id)}
          >
            {t.label}
          </a>
        ))}
      </nav>

      <article className="legal-article">
        {docId === 'about' && (
          <>
            <div className="legal-about-hero">
              <div className="legal-about-mark" aria-hidden="true">
                <Landmark size={24} strokeWidth={2.2} />
              </div>
              <div className="legal-about-hero-copy">
                <span className="legal-meta-pill">Economic Strategy &amp; Nation Simulation</span>
                <h1>About {GAME_TITLE}</h1>
                <p>
                  {GAME_TITLE} is a browser-based and Progressive Web App (PWA) macroeconomic strategy game where you
                  guide a nation from its earliest infrastructure into a diversified, competitive global economy.
                </p>
              </div>
            </div>

            <h2>What Is {GAME_TITLE}?</h2>
            <p>
              Available on desktop and mobile web browsers at{' '}
              <a href={SITE_CANONICAL_ORIGIN} onClick={(e) => handleLinkNav(e, 'home')}>
                {SITE_CANONICAL_ORIGIN}
              </a>
              , {GAME_TITLE} combines city-building visuals with interconnected fiscal, industrial, energy, and
              diplomatic simulation systems. Whether you play online with cloud saves and global rankings or locally
              in offline mode, every construction choice, tax setting, and research decision reshapes your nation&apos;s
              Real GDP and stability.
            </p>

            <h2>The Economy Simulation Concept</h2>
            <p>
              Rather than treating growth as a single linear counter, your nation operates as a balanced economic
              system. Constructing buildings creates jobs and sector output, but also consumes electricity and adds
              upkeep costs. Maintaining power supply above demand, keeping citizens happy and employed, repairing core
              civic infrastructure, and balancing tax rates against public spending directly influence economic growth,
              population expansion, and your standing on the global leaderboard.
            </p>

            <h2>Major Gameplay Systems &amp; Features</h2>
            <div className="legal-feature-grid">
              <section className="legal-feature-card">
                <div className="legal-feature-head">
                  <Building2 size={18} color="var(--blue)" />
                  <h3>3D City &amp; 227 Buildings Across 10 Sectors</h3>
                </div>
                <p>
                  Construct and upgrade 227 distinct buildings spanning Residential, Commercial, Industry, Energy,
                  Infrastructure, Agriculture, Technology, Health &amp; Education, Public Services, and Special
                  landmarks inside an interactive Three.js 3D city with day/night and weather modes, construction queues,
                  and a 6-category Recommended Buildings analyzer.
                </p>
              </section>

              <section className="legal-feature-card">
                <div className="legal-feature-head">
                  <TrendingUp size={18} color="var(--mint)" />
                  <h3>Governance, Supply Chains &amp; Mega-Projects</h3>
                </div>
                <p>
                  Select from 4 government types (Republic, Technocracy, Welfare State, Industrial State), adjust fiscal
                  taxes and spending, maintain Parliament, Hospitals, Schools, and Government Offices, research 101
                  technologies, run 5 production chains across 22 resources, manage sovereign bonds and 6 trade
                  treaties, and fund 21 multi-stage mega-projects.
                </p>
              </section>

              <section className="legal-feature-card">
                <div className="legal-feature-head">
                  <Trophy size={18} color="var(--gold)" />
                  <h3>Ranks, Quests, Stickers &amp; Landmarks</h3>
                </div>
                <p>
                  Choose from 40 countries and climb 26 national ranks from Beginner to Eternal Sovereign while
                  completing daily login rewards, 49 achievements, 14 challenges, and 9 weekly missions. Collect and fuse
                  70 stickers across 10 collections and unlock city landmarks, cosmetic frames, badges, and UI themes.
                </p>
              </section>

              <section className="legal-feature-card">
                <div className="legal-feature-head">
                  <Users size={18} color="var(--vio)" />
                  <h3>Multiplayer Leaderboard, Friends &amp; Offline Play</h3>
                </div>
                <p>
                  Sign in via Google or email to sync your nation in the cloud, compete on live Global, Country, and
                  Friends GDP leaderboards, build daily mutual Buddy Streaks for Buddy Coins, chat in private 1:1 Direct
                  Messages, and exchange gifts—or start immediately in local offline mode with no account required.
                </p>
              </section>
            </div>

            <h2>How Players Develop Their Economy</h2>
            <ol className="legal-steps-list">
              <li>
                <strong>Establish Your Nation:</strong> Choose a country flag, build foundational Farms, Housing, and
                Power capacity, and keep energy supply above 100% so businesses run at full output.
              </li>
              <li>
                <strong>Expand Sectors &amp; Production Chains:</strong> Invest in Commerce, Industry, Tech Parks, and
                resource chains (Fuel, Steel, Food, Electronics, and Chemicals) while upgrading high-ROI buildings.
              </li>
              <li>
                <strong>Govern &amp; Research:</strong> Commit balanced tax and spending reforms, enact policy stances,
                repair national infrastructure, research new technologies, and complete multi-stage government projects.
              </li>
              <li>
                <strong>Advance &amp; Compete:</strong> Earn income, level up, promote through national ranks, collect
                stickers and milestones, and measure your GDP against players worldwide.
              </li>
            </ol>

            <h2>Purpose &amp; Vision</h2>
            <p>
              {GAME_TITLE} is designed to make macroeconomic trade-offs—balancing taxation, energy security, public
              services, debt, trade diplomacy, and long-term capital investment—tactile, visual, and enjoyable in short
              sessions or extended strategy play across phones, tablets, and desktop PCs.
            </p>

            <h2>Publisher &amp; Support Information</h2>
            <div className="legal-contact-card">
              <div>
                <b>Application</b>
                <p>{GAME_TITLE} (Web &amp; Installable PWA)</p>
              </div>
              <div>
                <b>Official Website</b>
                <p>
                  <a href={SITE_CANONICAL_ORIGIN} onClick={(e) => handleLinkNav(e, 'home')}>
                    {SITE_CANONICAL_ORIGIN}
                  </a>
                </p>
              </div>
              <div>
                <b>Publisher &amp; Support Contact</b>
                {contactEmail ? (
                  <p>
                    <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
                  </p>
                ) : (
                  <p className="dim">Support email not configured.</p>
                )}
              </div>
            </div>

            <div className="legal-cta-row">
              <a href="/" className="btn sm primary" onClick={(e) => handleLinkNav(e, 'home')}>
                Play / Homepage
              </a>
              <a href="/privacy" className="btn sm" onClick={(e) => handleLinkNav(e, 'privacy')}>
                Privacy Policy
              </a>
              <a href="/contact" className="btn sm" onClick={(e) => handleLinkNav(e, 'contact')}>
                Contact Support
              </a>
            </div>
          </>
        )}

        {docId === 'privacy' && (
          <>
            <div className="legal-title-row">
              <ShieldCheck size={20} color="#2563eb" />
              <h1>Privacy Policy</h1>
            </div>
            <p className="dim">
              <strong>Effective Date / Last Updated:</strong> {PRIVACY_EFFECTIVE_DATE} · Applies to {GAME_TITLE} (
              {SITE_CANONICAL_ORIGIN}) in web browsers and installed PWA launches.
            </p>
            <p>
              This Privacy Policy explains what information {GAME_TITLE} collects, how it is used with Firebase
              services and in-game CETY promotional showcases, how your data is stored and protected, and what choices
              and rights you have.
            </p>

            <h2>1. Information We Collect</h2>
            <p>
              We collect only the data needed to operate gameplay, cloud accounts, optional social features, and
              voluntary promotional video rewards:
            </p>
            <ul>
              <li>
                <strong>Account details (when you sign in):</strong> Your Firebase user ID (UID), email address (when
                provided by Google Sign-In or email/password registration), chosen leader username, and selected country.
              </li>
              <li>
                <strong>Optional profile photo:</strong> If you choose to upload a profile picture, the client crops and
                compresses the image locally (up to 256×256 WebP/JPEG) and stores it for display on your profile,
                leaderboard row, friends list, gifts, and chat.
              </li>
              <li>
                <strong>Gameplay &amp; social records:</strong> Game save state, virtual currencies and economy receipts,
                public leaderboard stats (GDP, rank, level, cosmetics, online/last-seen status), government projects,
                friendships, friend requests, Buddy Streaks, gift offers, blocked player lists, player moderation
                reports, notifications, and 1:1 Direct Messages with friends.
              </li>
              <li>
                <strong>Optional push notification registration:</strong> If you explicitly enable update alerts in
                Settings on a supported Android or Windows browser, we store a Firebase Cloud Messaging (FCM) device
                token, salted device ID, platform/browser type, install mode, and app version.
              </li>
              <li>
                <strong>What we do not collect:</strong> We do not collect payment card numbers, banking details,
                precise GPS location, device contacts, or background camera/microphone feeds. All in-game currencies and
                items are virtual with no real-money checkout in the app.
              </li>
            </ul>

            <h2>2. Account &amp; Authentication Information</h2>
            <p>
              Authentication is provided by Google Firebase Authentication using Google Sign-In or email and password.
              We also store a single-session lock token per account so two active browser tabs or devices do not
              overwrite your cloud save, and an explicit logout flag in browser storage so signing out returns you to
              the welcome screen until you sign in again.
            </p>

            <h2>3. Gameplay Data &amp; Saved Progress</h2>
            <p>
              When signed in, your nation save, wallet, and public profile metrics synchronize with Google Cloud
              Firestore so you can resume progress across devices and appear on the leaderboard. If you choose{' '}
              <em>Play offline</em> without signing in, your progress stays locally on your device in browser{' '}
              <code>localStorage</code> under an offline-only key and is not uploaded to cloud servers.
            </p>

            <h2>4. Cookies &amp; Similar Technologies</h2>
            <p>
              {GAME_TITLE} uses browser <code>localStorage</code>, Cache Storage / Service Workers, and Firebase Auth
              storage to keep account saves isolated, remember graphics and changelog preferences, cache static app
              assets for PWA performance, and manage update notifications. {GAME_TITLE} does not run Google AdSense,
              Google Ad Manager, AdMob, or third-party advertising tracking cookies.
            </p>

            <h2>5. Firebase &amp; Google Service Usage</h2>
            <p>
              This site uses Google Firebase services—specifically Firebase Authentication, Cloud Firestore, Firebase
              Storage (for optional avatars), and Firebase Cloud Messaging (for optional update push notifications)—as
              well as Google Fonts for typography. Authenticated backend API routes verify your Firebase ID token
              before updating economy, social, avatar, or promotional video reward records.
            </p>

            <h2>6. Original CETY AI Promotional Videos &amp; Fair Limits</h2>
            <p>
              {GAME_TITLE} hosts exclusively original, CETY-owned AI promotional showcase videos on{' '}
              {SITE_CANONICAL_ORIGIN}. No external third-party ad networks serve ads or receive behavioral tracking
              data from the Ads hub. When you choose to watch a promotional video while signed in, Firestore stores
              only server-verified viewing counts (up to 5 per player per Asia/Karachi calendar day and a shared daily
              pool of 50 views across all players), playback session verification timestamps, and claimed milestone
              receipts under your account.
            </p>

            <h2>7. Anti-Abuse &amp; Session Integrity</h2>
            <p>
              To protect game balance and shared daily slots, the server verifies real playback duration and prevents
              simultaneous multi-tab slot reservations or automated tampering. Voluntary cancellations or media errors
              release reserved slots without penalty.
            </p>

            <h2>8. Service Providers &amp; Data Sharing</h2>
            <p>
              We do not sell your personal information. Data is shared only as needed to operate the application and its
              disclosed services:
            </p>
            <ul>
              <li>
                <strong>Infrastructure &amp; Backend Providers:</strong> Google LLC (Firebase Authentication, Cloud
                Firestore, Firebase Storage, Firebase Cloud Messaging, Google Fonts) and Vercel Inc. (web hosting and
                serverless API execution).
              </li>
              <li>
                <strong>Other Players (Public &amp; Social Features):</strong> Your chosen username, country flag,
                optional avatar, GDP, level, rank, cosmetics, and online/last-seen indicator appear on the public
                leaderboard. Direct messages, friend requests, and gift offers are shared with the players you interact
                with.
              </li>
            </ul>

            <h2>9. Data Retention &amp; Deletion</h2>
            <p>
              Cloud saves, wallets, and public profiles are retained while your account remains active so your nation is
              available across sessions. Local offline saves and UI preferences remain in your browser until you reset
              local progress or clear site storage. You can remove your uploaded profile picture at any time from the
              in-game profile editor, and disable optional update push notifications in Settings (which deletes your
              stored FCM device registration).
            </p>

            <h2>10. Account Deletion &amp; User Data Rights</h2>
            <p>
              In addition to removing your avatar, disabling notifications, resetting offline saves, or signing out
              directly in the app, you may request full deletion of your Firebase account, cloud save, leaderboard
              profile, and associated records at any time by emailing{' '}
              {contactEmail ? (
                <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
              ) : (
                'our support email listed on the Contact page'
              )}{' '}
              from (or identifying) your account email address or player UID. Subject to applicable law, you may also
              request access to or correction of your personal data, or withdraw consent for optional notifications.
            </p>

            <h2>11. Security Measures</h2>
            <p>
              We use HTTPS/TLS encryption in transit, Firebase Authentication token verification on server API routes,
              Firestore and Firebase Storage security rules restricting writes to authorized owners and participants,
              transactional economy updates, and server-verified playback tracking. While we apply reasonable technical
              safeguards, no online service or storage system can guarantee absolute security.
            </p>

            <h2>12. Children&apos;s Privacy &amp; Age Restrictions</h2>
            <p>
              {GAME_TITLE} is a general-audience economic simulation game and is not directed at children under 13 years
              of age (or the higher minimum digital consent age applicable in your jurisdiction, such as 13–16 in the EEA
              or UK). We do not knowingly collect personal information from children below the applicable age without
              parental consent. If you believe a child has provided personal data through the service, please contact us
              so we can remove it.
            </p>

            <h2>13. International Data Processing</h2>
            <p>
              Because Google Firebase and Vercel operate global cloud networks, data associated with your session may be
              processed and stored in countries outside your country of residence, including the United States and other
              server regions operated by those providers.
            </p>

            <h2>14. Policy Updates &amp; Effective Date</h2>
            <p>
              We may update this Privacy Policy from time to time to reflect gameplay updates, service providers, or
              regulatory requirements. When we make changes, we update the Effective Date at the top of this page.
            </p>

            <h2>15. Contact Information</h2>
            <p>
              For privacy questions, data access or deletion requests, or advertising inquiries, contact us at{' '}
              {contactEmail ? (
                <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
              ) : (
                'our support address'
              )}{' '}
              or visit the{' '}
              <a href="/contact" className="legal-inline-link" onClick={(e) => handleLinkNav(e, 'contact')}>
                Contact page
              </a>
              .
            </p>
          </>
        )}

        {docId === 'terms' && (
          <>
            <div className="legal-title-row">
              <FileText size={20} color="#2563eb" />
              <h1>Terms of Service</h1>
            </div>
            <p className="dim">
              By accessing or playing {GAME_TITLE} at {SITE_CANONICAL_ORIGIN}, you agree to these terms.
            </p>

            <h2>1. Virtual Economy &amp; Fair Play</h2>
            <p>
              Sovereign Coins, Diamonds, Buddy Coins, Stickers, Boosters, and Subscription perks are virtual in-game
              items with no real-world monetary value and cannot be exchanged for real currency. Manipulating game
              clients, forging network requests, or attempting to bypass daily limits or verification checks is
              prohibited.
            </p>

            <h2>2. CETY AI Promotional Videos</h2>
            <p>
              Watching CETY AI promotional showcase videos is completely voluntary. Availability is governed by a
              personal daily cap of 5 completed videos per player and a shared global pool of 50 completed videos per
              Asia/Karachi calendar day. Rewards are issued only after server-verified playback completion and explicit
              milestone claim confirmation.
            </p>

            <h2>3. Service Availability</h2>
            <p>
              We may update, rebalance, pause, or disable game features or promotional video showcases at any time to
              protect economy integrity or maintain platform stability.
            </p>
          </>
        )}

        {docId === 'advertising-disclosure' && (
          <>
            <div className="legal-title-row">
              <Info size={20} color="#2563eb" />
              <h1>Advertising Disclosure</h1>
            </div>
            <p className="dim">
              Transparency notice for voluntary CETY AI promotional videos inside {GAME_TITLE}.
            </p>

            <h2>1. Original First-Party Showcase Library</h2>
            <p>
              {GAME_TITLE} serves exclusively original CETY-owned AI promotional videos hosted for players on{' '}
              {SITE_CANONICAL_ORIGIN}. No third-party advertiser networks (such as Google AdSense, Google Ads, Google Ad
              Manager, or AdMob) are used on this domain.
            </p>

            <h2>2. Voluntary Viewing Limits &amp; Milestone Rewards</h2>
            <ul>
              <li>Players choose voluntarily whether to watch showcase videos from the Ads page.</li>
              <li>
                Personal verified views are capped at 5 per player per day, alongside a shared global daily pool of 50
                views across all players (both resetting at 00:00 Asia/Karachi time on trusted server clocks).
              </li>
              <li>
                Cumulative verified completions carry permanently across days and unlock one-time milestone claims
                (5 Buddy Coins at 5 videos, 50 Diamonds at 8 videos, or one chosen 7-day subscription at 15 videos).
              </li>
              <li>
                All completions and milestone claims are verified atomically on the server before updating your account
                wallet.
              </li>
            </ul>
          </>
        )}

        {docId === 'contact' && (
          <>
            <div className="legal-title-row">
              <Mail size={20} color="#2563eb" />
              <h1>Contact</h1>
            </div>
            <p className="dim">
              Support, privacy requests, bug reports, and publisher correspondence for {GAME_TITLE}.
            </p>

            <div className="legal-contact-card">
              <div>
                <b>Website</b>
                <p>
                  <a href={SITE_CANONICAL_ORIGIN} onClick={(e) => handleLinkNav(e, 'home')}>
                    {SITE_CANONICAL_ORIGIN}
                  </a>
                </p>
              </div>
              <div>
                <b>Support, Privacy &amp; Publisher Email</b>
                {contactEmail ? (
                  <p>
                    <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
                  </p>
                ) : (
                  <p className="dim">
                    Owner contact email has not been configured yet (<code>VITE_ADS_CONTACT_EMAIL</code>).
                  </p>
                )}
              </div>
              <div>
                <b>Account Data &amp; Deletion Requests</b>
                <p className="dim">
                  To request account or cloud save deletion, email the support address above and include your account
                  email or player UID.
                </p>
              </div>
              <div>
                <b>In-App Diagnostics</b>
                <p className="dim">
                  Signed-in and offline players can also review error logs and app version details inside Settings →
                  Help &amp; Support.
                </p>
              </div>
            </div>

            <div className="legal-cta-row">
              <a href="/" className="btn sm primary" onClick={(e) => handleLinkNav(e, 'home')}>
                Back to Homepage
              </a>
              <a href="/about" className="btn sm" onClick={(e) => handleLinkNav(e, 'about')}>
                About the Game
              </a>
              <a href="/privacy" className="btn sm" onClick={(e) => handleLinkNav(e, 'privacy')}>
                Privacy Policy
              </a>
            </div>
          </>
        )}
      </article>

      <footer className="legal-footer" aria-label="Public page navigation">
        <a href="/" className="legal-inline-link" onClick={(e) => handleLinkNav(e, 'home')}>
          Homepage
        </a>
        <a href="/about" className="legal-inline-link" onClick={(e) => handleLinkNav(e, 'about')}>
          About
        </a>
        <a href="/privacy" className="legal-inline-link" onClick={(e) => handleLinkNav(e, 'privacy')}>
          Privacy Policy
        </a>
        <a href="/terms" className="legal-inline-link" onClick={(e) => handleLinkNav(e, 'terms')}>
          Terms of Service
        </a>
        <a
          href="/advertising-disclosure"
          className="legal-inline-link"
          onClick={(e) => handleLinkNav(e, 'advertising-disclosure')}
        >
          Advertising Disclosure
        </a>
        <a href="/contact" className="legal-inline-link" onClick={(e) => handleLinkNav(e, 'contact')}>
          Contact
        </a>
      </footer>
    </div>
  );
};

interface LegalModalProps {
  docId: LegalDocId | null;
  onSelectDoc: (docId: LegalDocId) => void;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ docId, onSelectDoc, onClose }) => {
  if (!docId) return null;
  return (
    <div
      className="modal legal-modal-wrap"
      role="dialog"
      aria-modal="true"
      aria-label="Information and Legal Pages"
      onClick={onClose}
    >
      <div className="card legal-modal-card" onClick={(e) => e.stopPropagation()}>
        <LegalPageView docId={docId} onSelectDoc={onSelectDoc} onBack={onClose} />
      </div>
    </div>
  );
};
