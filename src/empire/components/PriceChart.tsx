import React, { useMemo, useState } from 'react';
import type { MarketQuote } from '../types';

interface PriceChartProps {
  quote: MarketQuote;
  range: '24h' | '7d' | '30d';
  onChangeRange: (next: '24h' | '7d' | '30d') => void;
  height?: number;
}

export const PriceChart: React.FC<PriceChartProps> = ({
  quote,
  range,
  onChangeRange,
  height = 220,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 640;
  const padX = 12;
  const padY = 18;

  const isPositive = quote.change24hPct >= 0;
  const strokeColor = isPositive ? '#22c55e' : '#e05d5d';
  const fillId = `grad_${quote.symbol}_${range}`;

  const geometry = useMemo(() => {
    const pts = quote.history;
    if (pts.length < 2) {
      return { line: '', area: '', coords: [] as Array<{ x: number; y: number; tsMs: number; price: number }> };
    }
    const prices = pts.map((p) => p.price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const span = Math.max(0.01, max - min);
    const plotW = width - padX * 2;
    const plotH = height - padY * 2;

    const coords = pts.map((p, i) => ({
      x: padX + (i / (pts.length - 1)) * plotW,
      y: padY + (1 - (p.price - min) / span) * plotH,
      tsMs: p.tsMs,
      price: p.price,
    }));

    const line = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`;

    return { line, area, coords };
  }, [quote.history, height]);

  const activePoint =
    hoverIdx !== null && geometry.coords[hoverIdx] ? geometry.coords[hoverIdx] : null;

  const handlePointer = (e: React.MouseEvent<SVGSVGElement> | React.TouchEvent<SVGSVGElement>) => {
    if (geometry.coords.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0]?.clientX ?? 0 : e.clientX;
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.round(rel * (geometry.coords.length - 1));
    setHoverIdx(idx);
  };

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="text-sm font-mono tabular-nums text-[#a3b1c6]">
          {activePoint ? (
            <>
              <span className="text-[#f3f5f8] font-semibold">
                WC {activePoint.price.toFixed(2)}
              </span>
              <span className="mx-2 text-white/30">·</span>
              <span>
                {new Date(activePoint.tsMs).toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </>
          ) : (
            <>
              <span>High WC {quote.high24h.toFixed(2)}</span>
              <span className="mx-2 text-white/30">·</span>
              <span>Low WC {quote.low24h.toFixed(2)}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1 bg-white/[0.04] p-1 rounded-lg border border-white/[0.08]">
          {(['24h', '7d', '30d'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onChangeRange(r)}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                range === r
                  ? 'bg-[#d4a84f] text-[#0a0c10]'
                  : 'text-[#9aa5b5] hover:text-[#f3f5f8]'
              }`}
            >
              {r.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="w-full rounded-xl bg-[#0d1118] border border-white/[0.07] overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full block touch-none select-none"
          style={{ height }}
          onMouseMove={handlePointer}
          onMouseLeave={() => setHoverIdx(null)}
          onTouchMove={handlePointer}
          onTouchEnd={() => setHoverIdx(null)}
          role="img"
          aria-label={`${quote.symbol} price chart`}
        >
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((frac) => {
            const y = padY + frac * (height - padY * 2);
            return (
              <line
                key={frac}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray="4 4"
              />
            );
          })}
          {geometry.area && <path d={geometry.area} fill={`url(#${fillId})`} />}
          {geometry.line && (
            <path
              d={geometry.line}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {activePoint && (
            <>
              <line
                x1={activePoint.x}
                y1={padY}
                x2={activePoint.x}
                y2={height - padY}
                stroke="rgba(212,168,79,0.45)"
                strokeWidth="1"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="4.5"
                fill="#0a0c10"
                stroke="#d4a84f"
                strokeWidth="2"
              />
            </>
          )}
        </svg>
      </div>
    </div>
  );
};
