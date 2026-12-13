import React, { memo, useMemo } from 'react';
import { BUILDING_CATEGORIES } from '../../game/constants';
import { computeEconomySnapshot, computeNationalStability, formatNumber } from '../../game/rules';
import type { BuildingCategory, GameState } from '../../game/types';
import { GdpChart } from '../GdpChart';
import { BarChart3, CheckCircle2 } from '../GameIcons';

interface GovtTabProps {
  state: GameState;
  serverOffsetMs?: number;
}

/** Economy tab: the detailed Economy Stats dashboard is the sole remaining view. */
export const GovtTab: React.FC<GovtTabProps> = memo(({ state, serverOffsetMs = 0 }) => {
  const nowSrv = state.t || Date.now() + serverOffsetMs;
  const econSnap = useMemo(
    () => computeEconomySnapshot(state, { nowMs: nowSrv }),
    [state, nowSrv],
  );
  const growthPct = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        econSnap.stabilityScore ??
          computeNationalStability(state, econSnap.energyRatio, econSnap.inflationRate, econSnap.realGdp),
      ),
    ),
  );
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - growthPct / 100);
  const expensesPerMin = (econSnap.maintCost + econSnap.salaryCost + econSnap.welfareCost) * 60;
  const incomePerMin = econSnap.buildingGross * 60;
  const netProfitPerMin = econSnap.net * 60;
  const tradePerMin = incomePerMin * Math.max(0, econSnap.tradeExportBonus);

  return (
<div data-testid="economy-stats-view">
  <div className="home-card econ-overview-hero" style={{ marginBottom: 12 }}>
    <div className="home-card-head">
      <div>
        <span className="home-muted-kicker">Total Economy</span>
        <div className="home-gdp-figure" style={{ marginTop: 2 }}>
          <strong>₨ {formatNumber(econSnap.realGdp)}</strong>
          <span className={netProfitPerMin >= 0 ? 'home-delta up' : 'home-delta down'}>
            {netProfitPerMin >= 0 ? '▲' : '▼'} ₨ {formatNumber(Math.abs(netProfitPerMin))}/m
          </span>
        </div>
      </div>
      <span className="home-range-chip">Live Macro</span>
    </div>

    <GdpChart history={state.hist} currentGdp={econSnap.realGdp} />

    <div className="home-kpi-2x2" style={{ marginTop: 10 }}>
      <div className="home-kpi-tile">
        <small>Gross Income / min</small>
        <b style={{ color: 'var(--mint)' }}>₨ {formatNumber(incomePerMin)}</b>
        <span>Tax &amp; industry flow</span>
      </div>
      <div className="home-kpi-tile">
        <small>Expenses / min</small>
        <b style={{ color: 'var(--pink)' }}>−₨ {formatNumber(expensesPerMin)}</b>
        <span>Maint &amp; public payroll</span>
      </div>
      <div className="home-kpi-tile">
        <small>Trade Output / min</small>
        <b style={{ color: 'var(--cy)' }}>₨ {formatNumber(tradePerMin)}</b>
        <span>+{Math.round(econSnap.tradeExportBonus * 100)}% export lift</span>
      </div>
      <div className="home-kpi-tile">
        <small>Net Profit / min</small>
        <b style={{ color: netProfitPerMin >= 0 ? 'var(--mint)' : 'var(--pink)' }}>
          ₨ {formatNumber(netProfitPerMin)}
        </b>
        <span>{econSnap.inflationRate.toFixed(1)}% CPI inflation</span>
      </div>
    </div>
  </div>

  <div className="home-card home-growth-card" style={{ marginBottom: 12 }}>
    <div className="home-growth-body">
      <div className="home-ring-wrap" aria-label={`Economic Stability ${growthPct}%`}>
        <svg viewBox="0 0 88 88" width="84" height="84">
          <circle cx="44" cy="44" r={radius} stroke="var(--well-deep)" strokeWidth="10" fill="none" />
          <circle
            cx="44"
            cy="44"
            r={radius}
            stroke="#10b981"
            strokeWidth="10"
            strokeLinecap="round"
            fill="none"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 44 44)"
          />
        </svg>
        <span>{growthPct}%</span>
      </div>
      <div className="home-growth-copy">
        <span className="home-growth-pill">
          <CheckCircle2 size={15} color="#10b981" />
          <span>
            {econSnap.cycle ? `${econSnap.cycle.charAt(0).toUpperCase()}${econSnap.cycle.slice(1)}` : 'Stable'} · {growthPct >= 55 ? 'On Track' : 'Needs Stabilization'}
          </span>
        </span>
        <p>
          {econSnap.cycleReason || `Grid ${econSnap.energySupply}/${econSnap.energyDemand} MW · Jobs ${Math.round(econSnap.employmentRate * 100)}% · Housing ${Math.round(econSnap.housingRatio * 100)}%`}
        </p>
      </div>
    </div>
  </div>

  <div className="econ-stats">
    <div className="econ-tile">
      <small>Real National GDP</small>
      <b style={{ color: 'var(--gold)' }}>₨ {formatNumber(econSnap.realGdp)}</b>
      <span>Backed by capital, flow &amp; human capital</span>
    </div>
    <div className="econ-tile">
      <small>Net Income / min</small>
      <b style={{ color: 'var(--mint)' }}>₨ {formatNumber(econSnap.net * 60)}</b>
      <span>Gross ₨ {formatNumber(econSnap.buildingGross * 60)}/m</span>
    </div>
    <div className="econ-tile">
      <small>Operating Costs / min</small>
      <b style={{ color: 'var(--pink)' }}>
        −₨ {formatNumber((econSnap.maintCost + econSnap.salaryCost + econSnap.welfareCost) * 60)}
      </b>
      <span>
        Maint {formatNumber(econSnap.maintCost * 60)} · Wages {formatNumber(econSnap.salaryCost * 60)}
      </span>
    </div>
    <div className="econ-tile">
      <small>Power Grid Balance</small>
      <b style={{ color: econSnap.energyRatio >= 1 ? 'var(--mint)' : 'var(--pink)' }}>
        {econSnap.energySupply} / {econSnap.energyDemand} MW
      </b>
      <span>Grid efficiency ×{econSnap.energyFactor.toFixed(2)}</span>
    </div>
    <div className="econ-tile">
      <small>National Employment</small>
      <b style={{ color: econSnap.employmentRate >= 0.65 ? 'var(--mint)' : 'var(--gold)' }}>
        {Math.round(econSnap.employmentRate * 100)}%
      </b>
      <span>
        {formatNumber(econSnap.jobsCreated)} / {formatNumber(econSnap.laborPool)} jobs filled
      </span>
    </div>
    <div className="econ-tile">
      <small>Housing &amp; Safety</small>
      <b style={{ color: econSnap.housingRatio >= 0.9 ? 'var(--mint)' : 'var(--gold)' }}>
        {Math.round(econSnap.housingRatio * 100)}% Housing
      </b>
      <span>
        Cap {formatNumber(econSnap.housingCapacity)}M · Safety {Math.round(econSnap.publicSafetyScore)}%
      </span>
    </div>
    <div className="econ-tile">
      <small>Prices &amp; Inflation (CPI)</small>
      <b style={{ color: econSnap.inflationRate < -0.5 ? 'var(--cy)' : econSnap.inflationRate <= 3.8 ? 'var(--mint)' : 'var(--gold)' }}>
        {(econSnap.priceIndex ?? 100).toFixed(1)} · {econSnap.inflationRate >= 0 ? `+${econSnap.inflationRate.toFixed(1)}%` : `${econSnap.inflationRate.toFixed(1)}%`}
      </b>
      <span>
        {econSnap.inflationRate < -0.3 ? 'Deflation pressure' : econSnap.inflationRate > 4.5 ? 'Inflationary heat' : 'Price stability'} · Export +{Math.round(econSnap.tradeExportBonus * 100)}%
      </span>
    </div>
    <div className="econ-tile">
      <small>Supply vs Demand</small>
      <b style={{ color: (econSnap.supplyDemandRatio ?? 1) >= 0.92 ? 'var(--mint)' : 'var(--gold)' }}>
        ×{(econSnap.supplyDemandRatio ?? 1).toFixed(2)} Ratio
      </b>
      <span>
        Supply {formatNumber(econSnap.supplyIdx ?? 0)} / Demand {formatNumber(econSnap.demandIdx ?? 0)}
      </span>
    </div>
    <div className="econ-tile">
      <small>Purchasing Power &amp; Wages</small>
      <b style={{ color: (econSnap.purchasingPowerIdx ?? 100) >= 95 ? 'var(--mint)' : 'var(--pink)' }}>
        {Math.round(econSnap.purchasingPowerIdx ?? 100)} idx
      </b>
      <span>
        Wages ₨ {formatNumber((econSnap.realWage ?? 0) * 60)}/m · Living Cost {Math.round(econSnap.livingCostIdx ?? 100)}
      </span>
    </div>
    <div className="econ-tile">
      <small>Capacity &amp; Downtime</small>
      <b style={{ color: (econSnap.capacityUtilPct ?? 100) >= 88 ? 'var(--mint)' : 'var(--gold)' }}>
        {Math.round(econSnap.capacityUtilPct ?? 100)}% Utilized
      </b>
      <span>
        −{Math.round(econSnap.downtimePenaltyPct ?? 0)}% resource/power loss · Margin {Math.round(econSnap.operatingMarginPct ?? 0)}%
      </span>
    </div>
  </div>

  <div className="gxc" style={{ marginTop: 12 }}>
    <p style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
      <BarChart3 size={15} color="var(--cy)" />
      <b>Sector Output &amp; Utilization Breakdown (per min)</b>
    </p>
    <div className="sector-bars">
      {(() => {
        const cats = BUILDING_CATEGORIES.filter((c) => c.id !== 'all') as Array<{
          id: Exclude<BuildingCategory, 'all'>;
          label: string;
        }>;
        const colors: Record<Exclude<BuildingCategory, 'all'>, string> = {
          residential: 'var(--mint)',
          commercial: 'var(--pink)',
          industry: 'var(--gold)',
          energy: 'var(--gold2)',
          infrastructure: 'var(--blue)',
          agriculture: 'var(--mint)',
          technology: 'var(--cy)',
          healthcare_edu: 'var(--vio)',
          public_services: 'var(--cy)',
          special: 'var(--gold)',
        };
        const maxVal = Math.max(
          1,
          ...cats.map((c) => (econSnap.sectorIncome[c.id] || 0) * 60),
        );
        return cats.map((c) => {
          const perMin = (econSnap.sectorIncome[c.id] || 0) * 60;
          const pct = Math.max(0, Math.min(100, Math.round((perMin / maxVal) * 100)));
          const util = Math.round(econSnap.sectorUtil?.[c.id] ?? econSnap.capacityUtilPct ?? 100);
          return (
            <div key={c.id} className="sector-row">
              <div className="sector-row-top">
                <span>{c.label}{perMin > 0 ? ` (${util}% util)` : ''}</span>
                <b style={{ color: colors[c.id] }}>₨ {formatNumber(perMin)}/m</b>
              </div>
              <div className="sector-track">
                <b style={{ width: `${perMin > 0 ? Math.max(3, pct) : 0}%`, background: colors[c.id] }} />
              </div>
            </div>
          );
        });
      })()}
    </div>
  </div>
</div>
  );
});
