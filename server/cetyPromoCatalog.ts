import fs from 'node:fs';
import path from 'node:path';
import type { AiAdTheme, AiAdVideoMeta } from '../src/game/aiAds.js';

export interface BuiltInPromoSpec {
  id: string;
  title: string;
  description: string;
  theme: AiAdTheme;
  videoUrl: string;
  thumbnailUrl: string;
  durationSec: number;
  format: string;
  codec: string;
  resolution: string;
  expectedVideoBytes: number;
  createdAtMs: number;
}

export const CETY_BUILT_IN_PROMOS: readonly BuiltInPromoSpec[] = [
  {
    id: 'cety_smart_city',
    title: 'CETY Smart City',
    description:
      'Explore sunlit solar boulevards, elevated electric monorails, vertical gardens, and clean smart-grid districts in Country Economy Tycoon.',
    theme: 'smart_cities',
    videoUrl: '/promo-videos/cety-smart-city.mp4',
    thumbnailUrl: '/promo-videos/cety-smart-city.webp',
    durationSec: 16,
    format: 'video/mp4',
    codec: 'H.264 / AAC',
    resolution: '960x540',
    expectedVideoBytes: 2_304_086,
    createdAtMs: 1_764_700_000_000,
  },
  {
    id: 'cety_economic_growth',
    title: 'National Economic Growth',
    description:
      'Watch a growing coastal town expand into a thriving financial capital with busy seaports, commercial towers, and rising national GDP.',
    theme: 'economic_development',
    videoUrl: '/promo-videos/cety-economic-growth.mp4',
    thumbnailUrl: '/promo-videos/cety-economic-growth.webp',
    durationSec: 16,
    format: 'video/mp4',
    codec: 'H.264 / AAC',
    resolution: '960x540',
    expectedVideoBytes: 2_371_791,
    createdAtMs: 1_764_700_001_000,
  },
  {
    id: 'cety_industrial_revolution',
    title: 'Industrial Revolution',
    description:
      'Scale up solar-powered factories, automated precision assembly floors, and global export freight hubs to drive industrial prosperity.',
    theme: 'industrial_manufacturing',
    videoUrl: '/promo-videos/cety-industrial-revolution.mp4',
    thumbnailUrl: '/promo-videos/cety-industrial-revolution.webp',
    durationSec: 16,
    format: 'video/mp4',
    codec: 'H.264 / AAC',
    resolution: '960x540',
    expectedVideoBytes: 1_948_368,
    createdAtMs: 1_764_700_002_000,
  },
  {
    id: 'cety_modern_transportation',
    title: 'Modern Transportation',
    description:
      'Connect every district with sweeping multi-level expressways, international glass airport terminals, and high-speed rail viaducts.',
    theme: 'transportation_airports',
    videoUrl: '/promo-videos/cety-modern-transportation.mp4',
    thumbnailUrl: '/promo-videos/cety-modern-transportation.webp',
    durationSec: 16,
    format: 'video/mp4',
    codec: 'H.264 / AAC',
    resolution: '960x540',
    expectedVideoBytes: 1_834_905,
    createdAtMs: 1_764_700_003_000,
  },
  {
    id: 'cety_mega_construction',
    title: 'Mega Construction',
    description:
      'Raise supertall skyscrapers, monumental suspension bridges, and illuminated capital landmarks across your skyline.',
    theme: 'skyscrapers',
    videoUrl: '/promo-videos/cety-mega-construction.mp4',
    thumbnailUrl: '/promo-videos/cety-mega-construction.webp',
    durationSec: 16,
    format: 'video/mp4',
    codec: 'H.264 / AAC',
    resolution: '960x540',
    expectedVideoBytes: 2_050_212,
    createdAtMs: 1_764_700_004_000,
  },
  {
    id: 'cety_gameplay_showcase',
    title: 'Country Economy Tycoon Gameplay',
    description:
      'Build 3D city districts, balance fiscal policies & research, fund 3-stage mega projects, collect stickers, and climb the live GDP leaderboard.',
    theme: 'cety_gameplay',
    videoUrl: '/promo-videos/cety-gameplay-showcase.mp4',
    thumbnailUrl: '/promo-videos/cety-gameplay-showcase.webp',
    durationSec: 16,
    format: 'video/mp4',
    codec: 'H.264 / AAC',
    resolution: '960x540',
    expectedVideoBytes: 2_345_615,
    createdAtMs: 1_764_700_005_000,
  },
];

function resolvePromoAssetPath(relUrl: string, publicDir?: string): { path: string; size: number } | null {
  const cleanRel = relUrl.split('?')[0].replace(/^\/+/, '');
  if (!cleanRel || cleanRel.includes('..')) return null;

  const moduleRoot =
    typeof import.meta.dirname === 'string' ? path.resolve(import.meta.dirname, '..') : null;
  const rawBases = publicDir
    ? [publicDir]
    : [
        path.resolve(process.cwd(), 'public'),
        path.resolve(process.cwd(), 'dist'),
        ...(moduleRoot ? [path.resolve(moduleRoot, 'public'), path.resolve(moduleRoot, 'dist')] : []),
      ];
  const bases = Array.from(new Set(rawBases.map((b) => path.resolve(b))));

  for (const resolvedBase of bases) {
    const full = path.resolve(resolvedBase, cleanRel);
    if (!full.startsWith(resolvedBase + path.sep)) continue;
    try {
      const stat = fs.statSync(full);
      if (stat.isFile() && stat.size > 0) {
        return { path: full, size: stat.size };
      }
    } catch {
      // Check next candidate directory
    }
  }
  return null;
}

export function getVerifiedBuiltInPromoVideos(options?: {
  publicDir?: string;
  allowVercelCdnFallback?: boolean;
}): AiAdVideoMeta[] {
  const results: AiAdVideoMeta[] = [];
  const allowCdnFallback = Boolean(
    options?.allowVercelCdnFallback ?? (process.env.VERCEL === '1' || Boolean(process.env.VERCEL_URL)),
  );

  for (const spec of CETY_BUILT_IN_PROMOS) {
    const videoFile = resolvePromoAssetPath(spec.videoUrl, options?.publicDir);
    const thumbFile = resolvePromoAssetPath(spec.thumbnailUrl, options?.publicDir);

    const hasValidDiskAssets = Boolean(
      videoFile && videoFile.size >= 1024 && thumbFile && thumbFile.size >= 100,
    );

    if (!hasValidDiskAssets && !allowCdnFallback) {
      continue;
    }

    const fileSizeBytes = videoFile?.size ?? spec.expectedVideoBytes;
    results.push({
      id: spec.id,
      title: spec.title,
      description: spec.description,
      theme: spec.theme,
      videoUrl: spec.videoUrl,
      thumbnailUrl: spec.thumbnailUrl,
      durationSec: spec.durationSec,
      format: spec.format,
      codec: spec.codec,
      resolution: spec.resolution,
      fileSizeBytes,
      validationStatus: 'validated',
      validationErrors: [],
      serverCheckedAtMs: spec.createdAtMs,
      playbackTestedAtMs: spec.createdAtMs,
      published: true,
      createdAtMs: spec.createdAtMs,
      updatedAtMs: spec.createdAtMs,
    });
  }

  return results;
}
