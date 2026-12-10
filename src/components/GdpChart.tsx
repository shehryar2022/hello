import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { formatNumber } from '../game/rules';
import { useThemeDesignSystem } from '../themes/ThemeContext';
import { getThemeDesignProfileBySystem } from '../themes/themeSystem';
import { TrendingUp } from './GameIcons';

interface GdpChartProps {
  history: number[];
  currentGdp: number;
}

const CHART_SLICES = [12, 36, 60] as const;

export const GdpChart: React.FC<GdpChartProps> = memo(({ history, currentGdp }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const system = useThemeDesignSystem();
  const profile = getThemeDesignProfileBySystem(system);
  const [rangeIdx, setRangeIdx] = useState<0 | 1 | 2>(2);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [layoutTick, setLayoutTick] = useState(0);

  const sliceLen = CHART_SLICES[rangeIdx];
  const h = useMemo(() => history.slice(-sliceLen), [history, sliceLen]);
  const hasData = h.length >= 2;
  const first = hasData ? h[0] : currentGdp;
  const last = hasData ? h[h.length - 1] : currentGdp;
  const pct = first ? ((last - first) / first) * 100 : 0;

  useEffect(() => {
    setHoverIdx(null);
  }, [rangeIdx]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setLayoutTick((x) => x + 1));
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !hasData) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1.5);
    const W = c.clientWidth || 320;
    const H = 220;
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (c.width !== targetW || c.height !== targetH) {
      c.width = targetW;
      c.height = targetH;
    }

    const ctx = c.getContext('2d');
    if (!ctx) return;

    const pl = 8 * dpr;
    const pr = 8 * dpr;
    const pt = 50 * dpr;
    const pb = 10 * dpr;
    const w = c.width;
    const ht = c.height;
    const lo = Math.min(...h);
    const hi = Math.max(...h);
    const sp = hi - lo || Math.max(1, hi * 0.02);
    const mn = lo - sp * 0.12;
    const mx = hi + sp * 0.12;
    const n = h.length;

    const X = (i: number) => pl + (i / (n - 1)) * (w - pl - pr);
    const Y = (v: number) => pt + (1 - (v - mn) / (mx - mn)) * (ht - pt - pb);

    const isAngular = system === 'futuristic_neon' || system === 'fintech_pro';
    const drawPath = () => {
      ctx.beginPath();
      ctx.moveTo(X(0), Y(h[0]));
      for (let i = 1; i < n; i++) {
        if (isAngular) {
          ctx.lineTo(X(i), Y(h[i]));
        } else {
          ctx.quadraticCurveTo(X(i - 1), Y(h[i - 1]), (X(i - 1) + X(i)) / 2, (Y(h[i - 1]) + Y(h[i])) / 2);
        }
      }
      if (!isAngular) ctx.lineTo(X(n - 1), Y(h[n - 1]));
    };

    const colors = profile.chartColors;
    const s = hoverIdx != null ? Math.max(0, Math.min(n - 1, hoverIdx)) : n - 1;
    ctx.clearRect(0, 0, w, ht);
    const px = X(s);
    const py = Y(h[s]);
    const bw = Math.max(22 * dpr, ((w - pl - pr) / (n - 1)) * 2);

    let g = ctx.createLinearGradient(0, py, 0, ht);
    g.addColorStop(0, colors.fillTop);
    g.addColorStop(1, colors.fillBottom);
    ctx.fillStyle = g;
    ctx.fillRect(px - bw / 2, py, bw, ht - py);

    drawPath();
    ctx.lineTo(X(n - 1), ht);
    ctx.lineTo(X(0), ht);
    ctx.closePath();
    g = ctx.createLinearGradient(0, pt, 0, ht);
    g.addColorStop(0, colors.fillTop);
    g.addColorStop(1, colors.fillBottom);
    ctx.fillStyle = g;
    ctx.fill();

    if (system === 'fintech_pro') {
      // Institutional horizontal price reference lines
      ctx.save();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.06)';
      ctx.lineWidth = dpr;
      ctx.setLineDash([2 * dpr, 4 * dpr]);
      for (const ratio of [0.28, 0.54, 0.8]) {
        const gy = pt + ratio * (ht - pt - pb);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.setLineDash(system === 'fintech_pro' ? [2 * dpr, 4 * dpr] : [5 * dpr, 5 * dpr]);
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = dpr;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    if (system === 'fintech_pro') {
      ctx.moveTo(px, pt);
      ctx.lineTo(px, ht);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.save();
    if (system === 'futuristic_neon') {
      ctx.shadowColor = colors.stroke;
      ctx.shadowBlur = 10 * dpr;
    } else if (system === 'aurora_glass') {
      ctx.shadowColor = 'rgba(34, 211, 238, 0.55)';
      ctx.shadowBlur = 9 * dpr;
    } else if (system === 'neumorphism') {
      ctx.shadowColor = 'rgba(148, 163, 184, 0.45)';
      ctx.shadowOffsetY = 2.5 * dpr;
      ctx.shadowBlur = 5 * dpr;
    }
    drawPath();
    if (system === 'aurora_glass') {
      const auroraStroke = ctx.createLinearGradient(pl, 0, w - pr, 0);
      auroraStroke.addColorStop(0, '#38bdf8');
      auroraStroke.addColorStop(0.52, '#a78bfa');
      auroraStroke.addColorStop(1, '#2dd4bf');
      ctx.strokeStyle = auroraStroke;
    } else {
      ctx.strokeStyle = colors.stroke;
    }
    ctx.lineWidth = (system === 'claymorphism' ? 3.2 : system === 'fintech_pro' ? 2.15 : 2.5) * dpr;
    ctx.lineJoin = isAngular ? 'miter' : 'round';
    ctx.lineCap = isAngular ? 'butt' : 'round';
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = colors.dotRing;
    ctx.beginPath();
    if (system === 'futuristic_neon' || system === 'fintech_pro') {
      const r = (system === 'fintech_pro' ? 7 : 8) * dpr;
      ctx.rect(px - r, py - r, r * 2, r * 2);
    } else {
      ctx.arc(px, py, 9 * dpr, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = colors.dot;
    ctx.strokeStyle = system === 'futuristic_neon' ? '#050816' : system === 'aurora_glass' ? '#070b1d' : '#fff';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    if (system === 'futuristic_neon' || system === 'fintech_pro') {
      const r = (system === 'fintech_pro' ? 4 : 4.5) * dpr;
      ctx.rect(px - r, py - r, r * 2, r * 2);
    } else {
      ctx.arc(px, py, 5 * dpr, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();

    const label = `₨ ${formatNumber(h[s])}`;
    const fontFamily =
      system === 'futuristic_neon'
        ? '"Share Tech Mono", monospace'
        : system === 'fintech_pro'
          ? '"IBM Plex Mono", monospace'
          : system === 'aurora_glass'
            ? 'Sora, "JetBrains Mono", sans-serif'
            : system === 'neumorphism'
              ? 'Outfit, sans-serif'
              : system === 'claymorphism'
                ? 'Fredoka, sans-serif'
                : '"Plus Jakarta Sans", system-ui, sans-serif';
    ctx.font = `700 ${12 * dpr}px ${fontFamily}`;
    const tw = ctx.measureText(label).width + 20 * dpr;
    const th = 26 * dpr;
    const bx = Math.min(w - tw - 4 * dpr, Math.max(4 * dpr, px - tw / 2));
    let by = py - th - 14 * dpr;
    if (by < 2 * dpr) by = py + 16 * dpr;

    ctx.fillStyle = colors.tooltipBg;
    ctx.strokeStyle = colors.tooltipBorder;
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    const radius =
      system === 'futuristic_neon'
        ? 2 * dpr
        : system === 'fintech_pro'
          ? 4 * dpr
          : system === 'aurora_glass' || system === 'neumorphism'
            ? 12 * dpr
            : 9 * dpr;
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(bx, by, tw, th, radius);
    } else {
      ctx.rect(bx, by, tw, th);
    }
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = colors.tooltipText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + tw / 2, by + th / 2 + 0.5 * dpr);
  }, [h, hasData, hoverIdx, layoutTick, profile, system]);

  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasData || !canvasRef.current) return;
    const r = canvasRef.current.getBoundingClientRect();
    const idx = Math.max(0, Math.min(h.length - 1, Math.round(((e.clientX - r.left) / r.width) * (h.length - 1))));
    setHoverIdx(idx);
  };

  return (
    <div className={`gdpc gdpc--${system}`}>
      <div className="gdpc-h">
        <span className="gdpc-ic">
          <TrendingUp size={15} />
        </span>
        GDP history
      </div>
      <div className="gdpc-v">₨ {formatNumber(last)}</div>
      <div className={`gdpc-d ${pct >= 0 ? 'up' : 'dn'}`}>
        <i>
          {pct >= 0 ? '▲ +' : '▼ '}
          {pct.toFixed(1)}%
        </i>
        <span>vs {['1 min ago', '3 min ago', 'session start'][rangeIdx]}</span>
      </div>
      <div className="gdpc-cv">
        <canvas
          ref={canvasRef}
          height={220}
          onPointerMove={handlePointer}
          onPointerDown={handlePointer}
          onPointerLeave={() => setHoverIdx(null)}
        />
        {!hasData && (
          <p className="dim gdpc-m">Collecting data. Your first points appear in a few seconds.</p>
        )}
      </div>
      <div className="gdpc-r">
        {(['1 min', '3 min', '5 min'] as const).map((lbl, idx) => (
          <button
            key={lbl}
            type="button"
            className={rangeIdx === idx ? 'on' : ''}
            onClick={() => setRangeIdx(idx as 0 | 1 | 2)}
          >
            {lbl}
          </button>
        ))}
      </div>
    </div>
  );
});
