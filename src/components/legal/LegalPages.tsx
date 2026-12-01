import React from 'react';
import {
  GAME_TITLE,
  SITE_CANONICAL_ORIGIN,
  getConfiguredAdsContactEmail,
} from '../../ads/adsConfig';
import { ArrowLeft, FileText, Mail, ShieldCheck, Info } from '../GameIcons';

export type LegalDocId = 'privacy' | 'terms' | 'contact' | 'advertising-disclosure';

export function parseLegalRouteFromPath(pathname: string): LegalDocId | null {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  switch (normalized) {
    case '/privacy':
    case '/privacy-policy':
      return 'privacy';
    case '/terms':
    case '/terms-of-service':
      return 'terms';
    case '/contact':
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

interface LegalPageViewProps {
  docId: LegalDocId;
  onSelectDoc: (docId: LegalDocId) => void;
  onBack: () => void;
  standalone?: boolean;
}

const LEGAL_TABS: Array<{ id: LegalDocId; label: string }> = [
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

  return (
    <div className={standalone ? 'legal-standalone-shell' : 'legal-modal-inner'}>
      <div className="legal-header">
        <button
          type="button"
          className="ref-back-btn"
          aria-label="Back to game"
          onClick={onBack}
        >
          <ArrowLeft size={16} />
        </button>
        <div className="legal-header-copy">
          <b>{GAME_TITLE} · Legal &amp; Transparency</b>
          <small>{SITE_CANONICAL_ORIGIN}</small>
        </div>
      </div>

      <div className="legal-nav-pills" role="tablist" aria-label="Legal documents">
        {LEGAL_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={docId === t.id}
            className={`ref-pill-tab${docId === t.id ? ' on' : ''}`}
            onClick={() => onSelectDoc(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <article className="legal-article">
        {docId === 'privacy' && (
          <>
            <div className="legal-title-row">
              <ShieldCheck size={20} color="#2563eb" />
              <h1>Privacy Policy</h1>
            </div>
            <p className="dim">
              Applies to {GAME_TITLE} ({SITE_CANONICAL_ORIGIN}) on web browsers and installed PWA platforms.
            </p>

            <h2>1. Account &amp; Gameplay Data</h2>
            <p>
              When you sign in with Google or email/password via Firebase Authentication, we store your game save,
              chosen country, public leaderboard profile (username, avatar, GDP metrics), friends/messaging records,
              and economy receipts in Google Cloud Firestore so your progress persists across sessions and devices.
            </p>

            <h2>2. Offline &amp; Local Storage</h2>
            <p>
              Browser localStorage and service-worker caches store your local save state, graphics preferences, and
              PWA update metadata. If you play offline without signing in, data remains on your device unless you later
              link a cloud account.
            </p>

            <h2>3. Advertising, Cookies &amp; Google Services</h2>
            <p>
              When Google AdSense or Google Ad Manager is active on {SITE_CANONICAL_ORIGIN}, Google and its partners may
              use cookies or local identifiers to serve advertisements, enforce frequency caps, prevent fraud, and
              measure ad delivery. You may manage personalized advertising choices through Google&apos;s Ad Settings
              (https://adssettings.google.com) and browser cookie controls.
            </p>

            <h2>4. Rewarded Ad Progress Records</h2>
            <p>
              When rewarded advertisements are active and verified by our backend, Firestore stores only your verified
              ad completion counts (daily count keyed to Asia/Karachi calendar day and cumulative count) and claimed
              ad milestone receipts under your player account.
            </p>

            <h2>5. Data Deletion &amp; Contact</h2>
            <p>
              For privacy inquiries or account data requests, refer to the{' '}
              <button type="button" className="legal-inline-link" onClick={() => onSelectDoc('contact')}>
                Contact page
              </button>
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

            <h2>2. Rewarded Advertisements</h2>
            <p>
              Watching rewarded advertisements is completely voluntary. Ad availability depends on Google Ad Manager
              inventory, regional fill, browser support, and active server-side verification. Watching an ad does not
              guarantee availability or instant inventory at all times, and rewards are granted only after valid
              server-side verification and milestone claim confirmation.
            </p>

            <h2>3. Service Availability</h2>
            <p>
              We may update, rebalance, pause, or disable game features or advertising integrations at any time to
              protect economy integrity or comply with platform and publisher policies.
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
              Transparency notice for advertising and voluntary rewarded ads inside {GAME_TITLE}.
            </p>

            <h2>1. Publisher Advertising Integrations</h2>
            <p>
              {GAME_TITLE} prepares integration for Google AdSense and Google Ad Manager (GPT Web) on{' '}
              {SITE_CANONICAL_ORIGIN}. Active ad delivery requires valid publisher verification, domain approval,
              and configured ad-unit credentials.
            </p>

            <h2>2. Voluntary Rewarded Ads &amp; Verification</h2>
            <ul>
              <li>Players choose voluntarily whether to view a rewarded ad from the dedicated Ads page.</li>
              <li>
                Daily verified rewarded ads are capped at 15 per player per day (resetting at 00:00 Asia/Karachi time,
                measured by trusted server time).
              </li>
              <li>
                Ad completions are never credited from unverified client browser callbacks. Rewarded ad credits are
                issued only when cryptographic server-side verification is operational.
              </li>
              <li>
                Earned milestone rewards (5 Buddy Coins at 5 ads, 50 Diamonds at 8 ads, or one chosen 7-day
                subscription at 15 ads) are claimed atomically via server endpoints.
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
              Support, privacy, and publisher correspondence for {GAME_TITLE}.
            </p>

            <div className="legal-contact-card">
              <div>
                <b>Website</b>
                <p>{SITE_CANONICAL_ORIGIN}</p>
              </div>
              <div>
                <b>Support &amp; Publisher Email</b>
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
                <b>In-App Diagnostics</b>
                <p className="dim">
                  Signed-in players can also review error logs and app version details inside Settings → Help &amp;
                  Support.
                </p>
              </div>
            </div>
          </>
        )}
      </article>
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
    <div className="modal" role="dialog" aria-modal="true" aria-label="Legal and Transparency" onClick={onClose}>
      <div className="card legal-modal-card" onClick={(e) => e.stopPropagation()}>
        <LegalPageView docId={docId} onSelectDoc={onSelectDoc} onBack={onClose} />
      </div>
    </div>
  );
};
