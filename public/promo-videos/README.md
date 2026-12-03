# CETY AI Promotional Videos Assets

Place validated, browser-playable original Country Economy Tycoon (CETY) promotional videos and poster thumbnails here (or host them on any HTTPS static CDN/GitHub Pages/Cloudflare R2/Vercel static asset URL that serves proper `video/mp4` or `video/webm` MIME headers and `Content-Length` without paid billing).

## Recommended Video Specifications (Zero-Cost Spark + Vercel Hobby)

- **Format & Codec**: `.mp4` (H.264 / AVC + AAC audio, `+faststart` moov atom at start of file) or `.webm` (VP9/Opus)
- **Aspect Ratio**: `16:9` (e.g. `1280x720` or `960x540`)
- **Duration**: `15s – 30s` (accepted range: `5s – 180s`)
- **Recommended File Size**: `1 MB – 8 MB` per video so Vercel static builds stay fast and mobile players load smoothly
- **Poster Thumbnail**: `.webp`, `.png`, or `.jpg` (`1280x720` or `640x360`, under `150 KB`)

## Publishing Checklist

1. Save the `.mp4` and `.webp`/`.jpg` thumbnail in `public/promo-videos/` (e.g. `/promo-videos/smart-city-showcase.mp4` and `/promo-videos/smart-city-poster.webp`) or upload to a verified HTTPS origin.
2. Sign in with a verified admin account and open **Ads -> CETY AI Promotional Videos -> Admin Video Management**.
3. Add the video entry, run **Stage 1: Server Asset Check**, run **Stage 2: Browser Playback Test**, preview playback, and click **Publish**.

Videos remain unpublished and invisible to players until both server validation and real browser playback testing pass.
