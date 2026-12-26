import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Clock, Coins, LineChart, TrendingDown, TrendingUp } from 'lucide-react';
import {
  BE_ECONOMY_CONFIG,
  CRYPTO_CATALOG,
  STOCK_CATALOG,
  formatCurrency,
} from '../../config';
import { getMarketQuote } from '../../engine';
import type { EmpireGameController, MarketChartRange } from '../../useEmpireGame';

interface MarketViewProps {
  game: EmpireGameController;
  mode: 'stock' | 'crypto';
}

const CHART_RANGES: Array<{ id: MarketChartRange; label: string }> = [
  { id: '5m', label: '5m' },
  { id: '1h', label: '1h' },
  { id: '24h', label: '24h' },
  { id: '7d', label: '7d' },
  { id: 'all', label: 'All' },
];

export const MarketView: React.FC<MarketViewProps> = ({ game, mode }) => {
  const {
    state,
    nowMs,
    economyOverrides,
    marketRange,
    setMarketRange,
    liveQuotes,
    actionBusy,
    actions,
  } = game;
  const catalog = mode === 'stock' ? STOCK_CATALOG : CRYPTO_CATALOG;
  const [selectedSymbol, setSelectedSymbol] = useState(catalog[0].symbol);
  const [qtyInput, setQtyInput] = useState(mode === 'stock' ? '5' : '1');
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    setSelectedSymbol(mode === 'stock' ? STOCK_CATALOG[0].symbol : CRYPTO_CATALOG[0].symbol);
    setQtyInput(mode === 'stock' ? '5' : '1');
    setShowHistory(false);
  }, [mode]);

  const activeDef = catalog.find((c) => c.symbol === selectedSymbol) || catalog[0];
  const currentBucket = Math.floor(nowMs / BE_ECONOMY_CONFIG.MARKET_BUCKET_MS);
  const bucketMs = BE_ECONOMY_CONFIG.MARKET_BUCKET_MS;
  const secondsUntilTick = Math.max(
    1,
    Math.ceil(((currentBucket + 1) * bucketMs - nowMs) / 1000),
  );

  const quote = useMemo(() => {
    const serverQuote = liveQuotes[activeDef.symbol];
    if (
      serverQuote &&
      Math.floor((serverQuote.nextTickAtMs - 1) / bucketMs) === currentBucket &&
      serverQuote.history.length >= 2
    ) {
      return serverQuote;
    }
    return getMarketQuote(activeDef, nowMs, marketRange, economyOverrides);
  }, [activeDef, liveQuotes, currentBucket, bucketMs, nowMs, marketRange, economyOverrides]);

  const svgPoints = useMemo(() => {
    const pts = quote.history;
    if (pts.length < 2) return '';
    const min = Math.min(...pts.map((p) => p.price));
    const max = Math.max(...pts.map((p) => p.price));
    const span = Math.max(0.01, max - min);
    return pts
      .map((p, idx) => {
        const x = (idx / (pts.length - 1)) * 560;
        const y = 148 - ((p.price - min) / span) * 124;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [quote]);

  if (!state) return null;

  const isCrypto = mode === 'crypto';
  const tradeCurrency = isCrypto ? 'blackCash' : 'whiteCash';
  const unitPrefix = isCrypto ? 'BC' : 'WC';
  const holdingsMap = isCrypto ? state.crypto : state.stocks;
  const holding = holdingsMap[activeDef.symbol];
  const qty = Math.max(
    0,
    isCrypto
      ? Math.round((Number(qtyInput) || 0) * 100) / 100
      : Math.floor(Number(qtyInput) || 0),
  );

  const feeRate = isCrypto
    ? economyOverrides.cryptoFeeRate
    : economyOverrides.stockFeeRate;
  const rawOrderAmount = Math.round(qty * quote.price * 100) / 100;
  const estimatedFee = Math.round(rawOrderAmount * feeRate * 100) / 100;
  const totalBuyCost = Math.round((rawOrderAmount + estimatedFee) * 100) / 100;

  const holdingAvgCost = holding
    ? (isCrypto ? holding.avgCostBlackCash ?? holding.avgCostWhiteCash : holding.avgCostWhiteCash)
    : 0;
  const unrealizedPnl = holding
    ? Math.round((quote.price - holdingAvgCost) * holding.quantity * 100) / 100
    : 0;

  // Crypto sell settlement preview (Profit = BC principal + WC profit | Loss/Even = BC only)
  const netSellProceeds = Math.max(0, Math.round((rawOrderAmount - estimatedFee) * 100) / 100);
  const sellPrincipalCost = Math.round(holdingAvgCost * qty * 100) / 100;
  const sellIsProfit = netSellProceeds > sellPrincipalCost;
  const projectedSellWcProfit =
    isCrypto && sellIsProfit
      ? Math.round((netSellProceeds - sellPrincipalCost) * BE_ECONOMY_CONFIG.CRYPTO_PROFIT_WC_RATIO * 100) / 100
      : 0;
  const projectedSellBcReturn = isCrypto
    ? sellIsProfit
      ? sellPrincipalCost
      : netSellProceeds
    : netSellProceeds;

  const totalPortfolioVal = catalog.reduce((sum, a) => {
    const pos = holdingsMap[a.symbol];
    if (!pos || pos.quantity <= 0) return sum;
    return sum + pos.quantity * getMarketQuote(a, nowMs, '5m', economyOverrides).price;
  }, 0);

  const availableBalance = isCrypto ? state.blackCash : state.whiteCash;
  const tradeHistory = state.transactions.filter((t) =>
    isCrypto
      ? t.kind === 'crypto_buy' || t.kind === 'crypto_sell'
      : t.kind === 'stock_buy' || t.kind === 'stock_sell',
  );

  return (
    <div className="space-y-4">
      {/* Top Exchange Summary Banner */}
      <div className="be-glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl be-clay-icon bg-[#fdd766]/15 border border-[#fdd766]/40 flex items-center justify-center text-[#fdd766]">
            {isCrypto ? <Coins size={22} /> : <LineChart size={22} />}
          </div>
          <div>
            <h2 className="font-[Outfit,sans-serif] text-xl font-semibold text-white">
              {isCrypto ? 'Cryptocurrency Market' : 'Equity Stock Exchange'}
            </h2>
            <p className="text-xs text-[#9dc0f5]">
              {isCrypto
                ? 'Buy with Black Cash (BC) · Profitable exits return BC principal + net profit in White Cash (WC)'
                : 'Blue-chip equities & company shares traded exclusively in White Cash (WC)'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="be-clay-card rounded-xl px-3 py-2 flex items-center gap-1.5 text-[#fdd766] font-mono tabular-nums">
            <Clock size={13} />
            <span>Next update: {secondsUntilTick}s</span>
          </div>
          <div className="be-clay-card rounded-xl px-3.5 py-2">
            <span className="text-[#8db2ec]">Portfolio: </span>
            <strong className="font-mono tabular-nums text-white">
              {formatCurrency(totalPortfolioVal, tradeCurrency)}
            </strong>
          </div>
          <div className="be-clay-card rounded-xl px-3.5 py-2">
            <span className="text-[#8db2ec]">{isCrypto ? 'Black Cash: ' : 'White Cash: '}</span>
            <strong className="font-mono tabular-nums text-[#4ade80]">
              {formatCurrency(availableBalance, tradeCurrency)}
            </strong>
          </div>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="be-clay-btn px-3.5 py-2 bg-[#0e2252] text-white font-semibold"
          >
            {showHistory ? 'Back to Charts' : `Trade History (${tradeHistory.length})`}
          </button>
        </div>
      </div>

      {showHistory ? (
        <div className="be-glass rounded-2xl p-5 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">
            {isCrypto ? 'Crypto Trading History' : 'Stock Trading History'}
          </h3>
          {tradeHistory.length === 0 ? (
            <div className="text-xs text-[#8db2ec] py-6 text-center">No executions yet.</div>
          ) : (
            tradeHistory.map((tx) => (
              <div
                key={tx.id}
                className="flex justify-between items-center rounded-xl bg-[#071433]/85 border border-[#4498ff]/20 px-4 py-3 text-xs gap-3"
              >
                <div>
                  <div className="text-white font-medium">{tx.label}</div>
                  <div className="text-[11px] text-[#7ea3df]">
                    {new Date(tx.tsMs).toLocaleString()}
                  </div>
                </div>
                <span
                  className={`font-mono tabular-nums font-semibold shrink-0 ${
                    tx.amount >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'
                  }`}
                >
                  {tx.amount >= 0 ? '+' : ''}
                  {formatCurrency(tx.amount, tx.currency)}
                </span>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
          {/* Asset Directory */}
          <div className="be-glass rounded-2xl p-3 space-y-2">
            {catalog.map((asset) => {
              const q = getMarketQuote(asset, nowMs, '5m', economyOverrides);
              const pos = holdingsMap[asset.symbol];
              const active = asset.symbol === activeDef.symbol;
              return (
                <button
                  key={asset.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(asset.symbol)}
                  className={`w-full text-left rounded-xl p-3 transition flex items-center justify-between ${
                    active
                      ? 'be-glass-active'
                      : 'bg-[#071433]/75 hover:bg-[#0c2150] border border-transparent'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-white">{asset.symbol}</span>
                      <span className="text-[10px] text-[#8db2ec]">Vol {q.volatilityPct}%</span>
                    </div>
                    <div className="text-xs text-[#9dc0f5] truncate max-w-[145px]">
                      {asset.name}
                    </div>
                    {pos && pos.quantity > 0 && (
                      <div className="text-[10px] font-mono text-[#fdd766] mt-0.5">
                        Held: {pos.quantity}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="font-mono tabular-nums text-xs font-semibold text-white">
                      {unitPrefix} {q.price.toLocaleString()}
                    </div>
                    <div
                      className={`font-mono tabular-nums text-[11px] flex items-center justify-end gap-0.5 ${
                        q.change1mPct >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'
                      }`}
                    >
                      {q.change1mPct >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                      {q.change1mPct >= 0 ? '+' : ''}
                      {q.change1mPct}% (1m)
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Chart & Order Execution */}
          <div className="be-glass rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-[#fdd766] font-semibold">
                    {activeDef.sector}
                  </span>
                  <span className="text-[#6c8cc4]">·</span>
                  <span className="text-[#9dc0f5] inline-flex items-center gap-1">
                    <Activity size={13} className="text-[#fdd766]" />
                    {quote.marketEventLabel}
                  </span>
                </div>
                <h3 className="font-[Outfit,sans-serif] text-2xl font-bold text-white mt-1">
                  {activeDef.name} ({activeDef.symbol})
                </h3>
                <p className="text-xs text-[#9dc0f5] mt-1">{activeDef.profile}</p>
              </div>
              <div className="text-right">
                <div className="font-mono tabular-nums text-2xl font-bold text-white">
                  {unitPrefix} {quote.price.toLocaleString()}
                </div>
                <div className="text-[11px] text-[#8db2ec] font-mono tabular-nums">
                  Prev (1m): {unitPrefix} {quote.previousPrice.toLocaleString()} (
                  <span className={quote.change1mPct >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                    {quote.change1mPct >= 0 ? '+' : ''}
                    {quote.change1mPct}%
                  </span>
                  )
                </div>
                <div className="text-[11px] text-[#7ea3df] font-mono tabular-nums">
                  24h H: {unitPrefix} {quote.high24h.toLocaleString()} · L: {unitPrefix}{' '}
                  {quote.low24h.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {CHART_RANGES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setMarketRange(r.id);
                      void actions.refreshMarketQuotes(r.id);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                      marketRange === r.id
                        ? 'be-gold-btn'
                        : 'bg-[#071433] text-[#9dc0f5] hover:text-white'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[#8db2ec] font-mono">
                60s shared server ticks · {(feeRate * 100).toFixed(1)}% order fee
              </span>
            </div>

            <div className="rounded-xl bg-[#050e24] border border-[#4498ff]/25 p-3">
              <svg viewBox="0 0 560 160" className="w-full h-44 overflow-visible">
                <polyline
                  fill="none"
                  stroke={quote.change1mPct >= 0 ? '#4ade80' : '#f87171'}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={svgPoints}
                />
              </svg>
            </div>

            {holding && holding.quantity > 0 && (
              <div className="be-clay-card rounded-xl p-3.5 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[#8db2ec]">Position</div>
                  <div className="font-mono tabular-nums font-semibold text-white">
                    {holding.quantity}
                  </div>
                </div>
                <div>
                  <div className="text-[#8db2ec]">Avg Buy Cost</div>
                  <div className="font-mono tabular-nums font-semibold text-white">
                    {unitPrefix} {holdingAvgCost.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[#8db2ec]">Unrealized P&amp;L</div>
                  <div
                    className={`font-mono tabular-nums font-semibold ${
                      unrealizedPnl >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'
                    }`}
                  >
                    {unrealizedPnl >= 0 ? '+' : ''}
                    {unitPrefix} {unrealizedPnl.toLocaleString()}
                  </div>
                </div>
              </div>
            )}

            {/* Fee & Settlement Preview */}
            <div className="be-clay-card rounded-xl p-3.5 text-xs space-y-1.5">
              <div className="flex flex-wrap justify-between gap-2 text-[#9dc0f5]">
                <span>
                  Buy Total ({qty} {activeDef.symbol} + {(feeRate * 100).toFixed(1)}% fee)
                </span>
                <span className="font-mono tabular-nums font-semibold text-white">
                  {formatCurrency(totalBuyCost, tradeCurrency)}
                </span>
              </div>
              {holding && holding.quantity >= qty && qty > 0 && (
                <div className="flex flex-wrap justify-between gap-2 text-[#9dc0f5] pt-1 border-t border-[#4498ff]/15">
                  <span>Estimated Sell Settlement</span>
                  {isCrypto ? (
                    <span className="font-mono tabular-nums font-semibold text-[#4ade80]">
                      BC {projectedSellBcReturn.toLocaleString()}
                      {projectedSellWcProfit > 0
                        ? ` + WC ${projectedSellWcProfit.toLocaleString()} profit`
                        : ' (0 WC)'}
                    </span>
                  ) : (
                    <span className="font-mono tabular-nums font-semibold text-[#4ade80]">
                      WC {projectedSellBcReturn.toLocaleString()}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2.5 items-center pt-1">
              <input
                type="number"
                min={isCrypto ? 0.1 : 1}
                step={isCrypto ? 0.5 : 1}
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                aria-label="Order quantity"
                className="min-h-[44px] rounded-xl bg-[#050d22] border border-[#4498ff]/35 px-3.5 font-mono tabular-nums text-sm text-white"
              />
              <button
                type="button"
                disabled={actionBusy || qty <= 0 || availableBalance < totalBuyCost}
                onClick={() => void actions.executeMarketTrade(activeDef.symbol, 'buy', qty)}
                className="be-clay-btn be-gold-btn min-h-[44px] px-5 text-xs font-bold disabled:opacity-45 whitespace-nowrap"
              >
                Buy ({formatCurrency(totalBuyCost, tradeCurrency)})
              </button>
              <button
                type="button"
                disabled={actionBusy || qty <= 0 || !holding || holding.quantity < qty}
                onClick={() => void actions.executeMarketTrade(activeDef.symbol, 'sell', qty)}
                className="be-clay-btn min-h-[44px] px-5 bg-[#2a121b] border-[#e05d5d]/35 text-[#fca5a5] text-xs font-semibold disabled:opacity-45 whitespace-nowrap"
              >
                Sell
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
