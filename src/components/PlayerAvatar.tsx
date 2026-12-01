import React, { memo, useEffect, useId, useState } from 'react';
import { getCosmeticDef } from '../game/cosmetics';
import { CountryFlag } from './GameIcons';
import {
  getCachedPlayerAvatar,
  getCachedPlayerAvatarSource,
  getKnownPlayerAvatarMeta,
  isAcceptableAvatarUrl,
  loadPlayerAvatar,
  normalizeUidKey,
  subscribeAvatarUpdates,
} from '../services/avatarService';

export const DefaultPlayerAvatar: React.FC<{ size?: number; label?: string }> = memo(
  ({ size = 48, label = 'Leader' }) => {
    const gid = useId();
    const bgGradId = `paBg-${gid}`;
    const suitGradId = `paSuit-${gid}`;
    const initials = label
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('') || 'L';

    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="pa-default-svg"
      >
        <defs>
          <linearGradient id={bgGradId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop stopColor="#E0E7FF" />
            <stop offset="1" stopColor="#DBEAFE" />
          </linearGradient>
          <linearGradient id={suitGradId} x1="18" y1="40" x2="46" y2="64" gradientUnits="userSpaceOnUse">
            <stop stopColor="#1E293B" />
            <stop offset="1" stopColor="#334155" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="32" fill={`url(#${bgGradId})`} />
        <path
          d="M12 61c2.5-11.5 11-17 20-17s17.5 5.5 20 17"
          fill={`url(#${suitGradId})`}
        />
        <path d="M27 44l5 9 5-9h-10z" fill="#FFFFFF" />
        <path d="M32 45l-2.2 6.8L32 55l2.2-3.2L32 45z" fill="#2563EB" />
        <circle cx="32" cy="27" r="11.5" fill="#F6C8A5" />
        <path
          d="M20.5 26.5c0-7.2 5.1-12 11.5-12s11.5 4.8 11.5 12c-1.2-3.3-4.3-5.2-11.5-5.2s-10.3 1.9-11.5 5.2z"
          fill="#2B211B"
        />
        <circle cx="27.8" cy="27.2" r="1.4" fill="#1E293B" />
        <circle cx="36.2" cy="27.2" r="1.4" fill="#1E293B" />
        <path
          d="M28.2 31.8c1.1 1.3 2.3 1.8 3.8 1.8s2.7-.5 3.8-1.8"
          stroke="#9A5B3C"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <text
          x="52"
          y="16"
          textAnchor="middle"
          fontSize="0"
          fill="transparent"
        >
          {initials}
        </text>
      </svg>
    );
  },
);

export function usePlayerAvatar(
  uid: string | null | undefined,
  explicitUrl?: string,
  authoritative = false,
  avatarVer?: number,
): string | null {
  const key = normalizeUidKey(uid);
  const validExplicit = isAcceptableAvatarUrl(explicitUrl) ? explicitUrl.trim() : null;
  const knownMetaVer = getKnownPlayerAvatarMeta(key)?.ver ?? 0;
  const resolvedVer =
    typeof avatarVer === 'number' && Number.isFinite(avatarVer) && avatarVer >= 0
      ? Math.floor(avatarVer)
      : knownMetaVer;
  const hasVersionedAvatar = resolvedVer > 0 && validExplicit === null;
  const explicitlyCleared = explicitUrl === '' && !hasVersionedAvatar;
  const hasLiveCache = getCachedPlayerAvatarSource(key) === 'live';
  const [avatarUrl, setAvatarUrl] = useState<string | null>(() =>
    hasVersionedAvatar
      ? getCachedPlayerAvatar(key)
      : authoritative && (explicitlyCleared || validExplicit !== null)
        ? explicitlyCleared
          ? null
          : validExplicit
        : hasLiveCache
          ? getCachedPlayerAvatar(key)
          : explicitlyCleared
            ? null
            : validExplicit || getCachedPlayerAvatar(key) || null,
  );

  useEffect(() => {
    let mounted = true;
    const liveCached = getCachedPlayerAvatarSource(key) === 'live';

    if (hasVersionedAvatar) {
      const initial = getCachedPlayerAvatar(key);
      if (initial) {
        setAvatarUrl(initial);
      }
      void loadPlayerAvatar(key, undefined, {
        authoritative: Boolean(authoritative),
        avatarVer: resolvedVer,
      }).then((loaded) => {
        if (mounted) {
          setAvatarUrl(loaded);
        }
      });
    } else if (authoritative && (explicitlyCleared || validExplicit)) {
      const targetVal = explicitlyCleared ? null : validExplicit;
      setAvatarUrl(targetVal);
      void loadPlayerAvatar(key, explicitlyCleared ? '' : validExplicit!, {
        authoritative: true,
        avatarVer: resolvedVer,
      });
    } else if (liveCached) {
      setAvatarUrl(getCachedPlayerAvatar(key));
    } else if (explicitlyCleared) {
      setAvatarUrl(null);
      void loadPlayerAvatar(key, '', { authoritative: false }).then(() => {
        if (key !== 'offline') {
          void loadPlayerAvatar(key).then((loaded) => {
            if (mounted && loaded !== null) {
              setAvatarUrl(loaded);
            }
          });
        }
      });
    } else if (validExplicit) {
      setAvatarUrl(validExplicit);
      void loadPlayerAvatar(key, validExplicit, { authoritative: false }).then(() => {
        if (key !== 'offline') {
          void loadPlayerAvatar(key).then((loaded) => {
            if (mounted) {
              setAvatarUrl(loaded);
            }
          });
        }
      });
    } else {
      const initial = getCachedPlayerAvatar(key) || null;
      setAvatarUrl(initial);
      void loadPlayerAvatar(key).then((loaded) => {
        if (mounted) {
          setAvatarUrl(loaded);
        }
      });
    }

    const unsub = subscribeAvatarUpdates(key, (nextUrl) => {
      if (mounted) {
        setAvatarUrl(nextUrl);
      }
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [key, explicitlyCleared, validExplicit, authoritative, resolvedVer, hasVersionedAvatar]);

  return avatarUrl;
}

interface PlayerAvatarProps {
  uid?: string | null;
  username?: string;
  name?: string;
  countryCode?: string;
  size?: number | 'xs' | 'sm' | 'md' | 'lg';
  frameId?: string;
  animEnabled?: boolean;
  avatarUrlOverride?: string;
  avatarUrl?: string;
  avatarVer?: number;
  isAuthoritativeUrl?: boolean;
  showCountryBadge?: boolean;
  className?: string;
}

const AVATAR_SIZE_MAP: Record<'xs' | 'sm' | 'md' | 'lg', number> = {
  xs: 28,
  sm: 36,
  md: 48,
  lg: 64,
};

export const PlayerAvatar: React.FC<PlayerAvatarProps> = memo(({
  uid,
  username,
  name,
  countryCode = 'US',
  size = 48,
  frameId,
  animEnabled = true,
  avatarUrlOverride,
  avatarUrl,
  avatarVer,
  isAuthoritativeUrl = false,
  showCountryBadge = true,
  className = '',
}) => {
  const resolvedName = username || name || 'Leader';
  const resolvedPx = typeof size === 'number' ? size : AVATAR_SIZE_MAP[size] || 48;
  const normalizedKey = normalizeUidKey(uid);
  const resolvedVer =
    typeof avatarVer === 'number' && Number.isFinite(avatarVer) && avatarVer >= 0
      ? Math.floor(avatarVer)
      : (getKnownPlayerAvatarMeta(normalizedKey)?.ver ?? 0);
  const loadedUrl = usePlayerAvatar(
    uid,
    avatarUrlOverride ?? avatarUrl,
    isAuthoritativeUrl,
    resolvedVer,
  );
  const [imgFailed, setImgFailed] = useState(false);
  const failedRefreshUrlRef = React.useRef<string | null>(null);

  useEffect(() => {
    setImgFailed(false);
    failedRefreshUrlRef.current = null;
  }, [loadedUrl]);

  const inner = (
    <div
      className={`pa-circle ${className}`.trim()}
      style={{ width: resolvedPx, height: resolvedPx }}
    >
      {loadedUrl && !imgFailed ? (
        <img
          key={loadedUrl}
          src={loadedUrl}
          alt={`${resolvedName} profile photo`}
          className="pa-img"
          referrerPolicy="no-referrer"
          onError={() => {
            setImgFailed(true);
            if (normalizedKey !== 'offline' && failedRefreshUrlRef.current !== loadedUrl) {
              failedRefreshUrlRef.current = loadedUrl;
              void loadPlayerAvatar(normalizedKey, undefined, {
                forceRefresh: true,
                avatarVer: resolvedVer,
              });
            }
          }}
        />
      ) : (
        <DefaultPlayerAvatar size={resolvedPx} label={resolvedName} />
      )}
      {showCountryBadge && countryCode && (
        <span
          className="pa-flag-badge"
          title={countryCode}
        >
          <CountryFlag code={countryCode} alt={countryCode} className="pa-flag-img" />
        </span>
      )}
    </div>
  );

  const frameDef = frameId ? getCosmeticDef(frameId) : undefined;
  const frameClass = frameDef ? `cos-frame cos-frame--${frameDef.id}` : '';

  if (frameDef) {
    return (
      <span
        className={`pa-framed ${frameClass}${animEnabled ? '' : ' no-anim'}`.trim()}
        style={{ width: resolvedPx + 6, height: resolvedPx + 6 }}
      >
        <span className="cos-frame-inner pa-framed-inner">
          {inner}
        </span>
      </span>
    );
  }

  return inner;
});
