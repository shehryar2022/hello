import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { CityEngine, type CameraPresetMode } from '../city3d/CityEngine';
import { getVisualUpgradeStage } from '../city3d/buildingModels';
import { BUILDING_CATEGORIES, BUILDING_INCOME_MULTIPLIER, BUILDING_POLICIES, BUILDINGS, getBuildingLevelMultiplier, MAX_BUILDING_LEVEL } from '../game/constants';
import {
  buildingCost,
  bulkBuildingCost,
  canDemolishBuilding,
  canSetBuildingPolicy,
  canStartBuildingConstruction,
  canStartBuildingUpgrade,
  computeEconomySnapshot,
  formatNumber,
  getActiveBuildingPolicyId,
  getBuildingPolicyDef,
  getBuildingUpgradeQuote,
  getConstructionQueue,
  getDemolishRefund,
  getDevelopmentDiscount,
  getUpgradeQueue,
  isBuildingPolicyAllowedFor,
  totalBuildings,
} from '../game/rules';
import type {
  BuildingPolicyId,
  CityTimeMode,
  CityWeatherMode,
  GameState,
  GraphicsSettings,
  RuntimePerfStats,
} from '../game/types';
import {
  BuildingIcon,
  Camera,
  CashCoinIcon,
  CloudRain,
  Compass,
  Expand,
  Hammer,
  LoaderSpinnerIcon,
  Minimize2,
  Moon,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sun,
  Sunset,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from './GameIcons';

export interface City3DProps {
  state: GameState;
  graphics: GraphicsSettings;
  visible: boolean;
  tradeTier?: number;
  serverOffsetMs?: number;
  selectedBuildingId: string | null;
  focusRequest?: { id: string; seq: number } | null;
  previewLandmarkId?: string | null;
  landmarkFocusRequest?: { id: string; seq: number } | null;
  onSelectBuilding: (id: string | null) => void;
  onBuyBuilding: (id: string, qty: 1 | 5) => void;
  onUpgradeBuilding: (id: string) => void;
  onDemolishBuilding: (id: string, qty: 1 | 5) => void;
  onSetBuildingPolicy: (id: string, policyId: BuildingPolicyId) => void;
  onChangeTimeMode: (mode: CityTimeMode) => void;
  onChangeWeather: (mode: CityWeatherMode) => void;
  onPerfStats: (stats: RuntimePerfStats) => void;
}

const BUILDING_BY_ID = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));
const CAT_LABEL_BY_ID = Object.fromEntries(BUILDING_CATEGORIES.map((c) => [c.id, c.label]));
const formatRate = (n: number): string =>
  Math.abs(n) > 0 && Math.abs(n) < 10 ? n.toFixed(2) : formatNumber(n);

const City3DInner: React.FC<City3DProps> = ({
  state,
  graphics,
  visible,
  tradeTier = 0,
  serverOffsetMs = 0,
  selectedBuildingId,
  focusRequest,
  previewLandmarkId = null,
  landmarkFocusRequest,
  onSelectBuilding,
  onBuyBuilding,
  onUpgradeBuilding,
  onDemolishBuilding,
  onSetBuildingPolicy,
  onChangeTimeMode,
  onChangeWeather,
  onPerfStats,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CityEngine | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [webglLost, setWebglLost] = useState(false);
  const [engineReady, setEngineReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [camPreset, setCamPreset] = useState<CameraPresetMode>('overview');
  const [demolishConfirm, setDemolishConfirm] = useState(false);
  const [hoverTip, setHoverTip] = useState<{ id: string; x: number; y: number } | null>(null);

  // Latest callbacks & state in refs so async Three.js initialization receives fresh values
  const callbacksRef = useRef({
    onSelectBuilding,
    onPerfStats,
  });
  callbacksRef.current = { onSelectBuilding, onPerfStats };

  const latestPropsRef = useRef({
    graphics,
    visible,
    serverOffsetMs,
    selectedBuildingId,
    previewLandmarkId,
  });
  latestPropsRef.current = {
    graphics,
    visible,
    serverOffsetMs,
    selectedBuildingId,
    previewLandmarkId,
  };

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    let engine: CityEngine | null = null;
    let disposed = false;
    const rafId = window.requestAnimationFrame(() => {
      if (disposed || !mountRef.current) return;
      try {
        engine = new CityEngine(mountRef.current, latestPropsRef.current.graphics, {
          onSelectBuilding: (id) => {
            setDemolishConfirm(false);
            callbacksRef.current.onSelectBuilding(id);
          },
          onHoverBuilding: (id, clientX, clientY) => {
            if (!id || !host) {
              setHoverTip((prev) => (prev === null ? prev : null));
              return;
            }
            const rect = host.getBoundingClientRect();
            const nextX = Math.max(80, Math.min(rect.width - 80, clientX - rect.left));
            const nextY = Math.max(48, clientY - rect.top - 12);
            setHoverTip((prev) =>
              prev &&
              prev.id === id &&
              Math.abs(prev.x - nextX) < 4 &&
              Math.abs(prev.y - nextY) < 4
                ? prev
                : { id, x: nextX, y: nextY },
            );
          },
          onPerfStats: (stats) => callbacksRef.current.onPerfStats(stats),
          onWebglLostChange: (lost) => setWebglLost(lost),
        });
        engineRef.current = engine;
        engine.applyGraphicsSettings(latestPropsRef.current.graphics);
        engine.setVisible(latestPropsRef.current.visible);
        engine.setSelectedBuilding(latestPropsRef.current.selectedBuildingId);
        engine.syncState(
          latestStateRef.current,
          latestPropsRef.current.serverOffsetMs,
          latestPropsRef.current.previewLandmarkId,
        );
        setWebglError(false);
        setEngineReady(true);
      } catch {
        setWebglError(true);
        setEngineReady(false);
      }
    });

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      engine?.dispose();
      engineRef.current = null;
      setEngineReady(false);
    };
  }, []);

  // Compact key so 1Hz simulation clock ticks do not trigger unnecessary 3D scene rebuilds
  const citySyncSignature = useMemo(() => {
    const bEntries = Object.entries(state.b || {})
      .filter(([, count]) => (count || 0) > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, count]) => `${id}:${count}`)
      .join(',');
    const lvlEntries = Object.entries(state.gx?.lvl || {})
      .filter(([, lv]) => (lv || 1) > 1)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, lv]) => `${id}:${lv}`)
      .join(',');
    const queueIds = getConstructionQueue(state, 0)
      .map((q) => `${q.buildingId}@${q.finishAt}`)
      .join(',');
    const upgIds = getUpgradeQueue(state)
      .map((u) => `${u.buildingId}@${u.finishAt}`)
      .join(',');
    const ownedAssets = (state.cos || [])
      .filter((id) => id.startsWith('asset_'))
      .sort()
      .join(',');
    const megaSig = (state.megaProjects || [])
      .map((p) => `${p.type}:${p.stage ?? 1}:${p.status}:${p.claimed ? 1 : 0}`)
      .join(',');
    return `${bEntries}|${lvlEntries}|${queueIds}|${upgIds}|${ownedAssets}|${megaSig}|${previewLandmarkId || ''}|${state.cityTimeMode || 'auto'}|${state.cityWeather || 'clear'}`;
  }, [state.b, state.gx?.lvl, state.milestones, state.upgQueue, state.cos, state.megaProjects, previewLandmarkId, state.cityTimeMode, state.cityWeather]);

  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  // Push game state changes imperatively into 3D scene only when visual 3D state changes
  useEffect(() => {
    engineRef.current?.syncState(latestStateRef.current, serverOffsetMs, previewLandmarkId);
  }, [citySyncSignature, serverOffsetMs, previewLandmarkId]);

  useEffect(() => {
    engineRef.current?.applyGraphicsSettings(graphics);
  }, [graphics]);

  useEffect(() => {
    engineRef.current?.setVisible(visible);
    if (!visible) setHoverTip(null);
  }, [visible]);

  useEffect(() => {
    engineRef.current?.setSelectedBuilding(selectedBuildingId);
    setDemolishConfirm(false);
  }, [selectedBuildingId]);

  useEffect(() => {
    if (focusRequest?.id) {
      engineRef.current?.focusBuilding(focusRequest.id);
    }
  }, [focusRequest]);

  useEffect(() => {
    if (landmarkFocusRequest?.id) {
      engineRef.current?.focusDiamondLandmark(landmarkFocusRequest.id);
    }
  }, [landmarkFocusRequest]);

  const nowMs = state.t || Date.now() + serverOffsetMs;
  const selectedNowMs = selectedBuildingId ? Math.floor(nowMs / 1000) * 1000 : 0;
  const builtTotal = totalBuildings(state);

  const selectedData = useMemo(() => {
    if (!selectedBuildingId) return null;
    const def = BUILDING_BY_ID[selectedBuildingId];
    if (!def) return null;
    const count = state.b?.[def.id] || 0;
    const lv = Math.max(1, Math.min(MAX_BUILDING_LEVEL, state.gx?.lvl?.[def.id] || 1));
    const activePolicyId = getActiveBuildingPolicyId(state, def.id);
    const activePolicy = getBuildingPolicyDef(activePolicyId);
    const lvMult = getBuildingLevelMultiplier(lv);
    const disc = getDevelopmentDiscount(state, selectedNowMs);
    const snap = computeEconomySnapshot(state, { tradeTier, nowMs: selectedNowMs });

    const incPerUnit = def.inc * BUILDING_INCOME_MULTIPLIER * lvMult * activePolicy.incomeMult;
    const maintPerUnit = def.maint * (1 + Math.pow(lv - 1, 0.85) * 0.14) * activePolicy.maintMult;
    const jobsPerUnit = Math.round(def.jobs * (1 + (lv - 1) * 0.04) * activePolicy.jobsMult);
    const sharePct =
      snap.buildingGross > 0 && count > 0 ? ((incPerUnit * count) / snap.buildingGross) * 100 : 0;

    const buy1Check = canStartBuildingConstruction(state, def.id, 1, selectedNowMs);
    const buy5Check = canStartBuildingConstruction(state, def.id, 5, selectedNowMs);
    const nextCost1 = buy1Check.cost || buildingCost(def, count, disc);
    const nextCost5 = buy5Check.cost || bulkBuildingCost(def, count, 5, disc);
    const upgQuote = getBuildingUpgradeQuote(state, def.id, selectedNowMs);
    const upgCheck = canStartBuildingUpgrade(state, def.id, selectedNowMs);
    const upgSlot = getUpgradeQueue(state).find((u) => u.buildingId === def.id);
    const upgLeftSec = upgSlot ? Math.max(0, Math.ceil((upgSlot.finishAt - selectedNowMs) / 1000)) : 0;
    const upCost = upgQuote?.cost || 0;
    const refund1 = getDemolishRefund(def, 1);
    const queueSlot = getConstructionQueue(state, selectedNowMs).find((q) => q.buildingId === def.id);
    const queueLeftSec = queueSlot ? Math.max(0, Math.ceil((queueSlot.finishAt - selectedNowMs) / 1000)) : 0;

    const canUpgrade = upgCheck.ok;
    const rankBlocked = (state.rank || 1) < (def.reqRank || 1);
    const buildingsBlocked = builtTotal < (def.reqBuildings || 0);
    const techBlocked = def.reqTech ? !state.tech?.[def.reqTech] : false;
    const demoCheck = canDemolishBuilding(state, def.id, 1);

    return {
      def,
      count,
      lv,
      incPerUnit,
      maintPerUnit,
      jobsPerUnit,
      sharePct,
      buy1Ok: buy1Check.ok,
      buy5Ok: buy5Check.ok,
      nextCost1,
      nextCost5,
      upCost,
      upgReason: upgCheck.reason,
      upgInProgress: Boolean(upgSlot),
      upgLeftSec,
      refund1,
      activePolicyId,
      activePolicy,
      isQueued: Boolean(queueSlot),
      queueLeftSec,
      canUpgrade,
      rankBlocked,
      buildingsBlocked,
      techBlocked,
      canDemolish: demoCheck.ok,
      demolishReason: demoCheck.reason,
      mult: lvMult,
    };
  }, [selectedBuildingId, state, tradeTier, selectedNowMs, builtTotal]);

  const timeMode: CityTimeMode = state.cityTimeMode || 'auto';
  const weatherMode: CityWeatherMode = state.cityWeather || 'clear';
  const hoverDef = hoverTip ? BUILDING_BY_ID[hoverTip.id] : null;
  const hoverCount = hoverDef ? state.b?.[hoverDef.id] || 0 : 0;

  const handlePreset = (preset: CameraPresetMode) => {
    setCamPreset(preset);
    engineRef.current?.setCameraPreset(preset);
  };

  return (
    <div
      className={`city3d-shell${expanded ? ' is-expanded' : ''}${visible ? '' : ' is-hidden'}`}
      data-testid="city-3d"
      aria-hidden={!visible}
    >
      <div className="sky city3d-viewport">
        {webglError ? (
          <div className="city3d-fallback" data-testid="city3d-fallback">
            <BuildingIcon id="business_districts" size={32} color="#ffc23d" />
            <div>
              <b>3D National City Overview</b>
              <p>
                {builtTotal} active buildings across {BUILDINGS.length} national urban sectors. Use the Build tab or
                click Retry to restore WebGL rendering.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div ref={mountRef} className="city3d-canvas-host" />
            {!engineReady && !webglLost && (
              <div className="city3d-loading-badge" role="status" data-testid="city3d-loading">
                <LoaderSpinnerIcon size={15} />
                <span>Loading 3D City models &amp; textures…</span>
              </div>
            )}
            {webglLost && (
              <div className="city3d-fallback" data-testid="city3d-fallback">
                <BuildingIcon id="business_districts" size={32} color="#ffc23d" />
                <div>
                  <b>3D Viewport Paused (WebGL Context Restoring)</b>
                  <p>
                    {builtTotal} active buildings across {BUILDINGS.length} national urban sectors. Waiting for WebGL
                    context restoration.
                  </p>
                </div>
              </div>
            )}
          </>
        )}

        {/* Top camera + atmosphere toolbar (solid/rgba surface — zero backdrop-filter!) */}
        <div className="city3d-hud-top" role="toolbar" aria-label="3D City Camera Controls">
          <div className="city3d-hud-group">
            {(['overview', 'aerial', 'closeup', 'harbor'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                className={`city3d-pill-btn${camPreset === preset ? ' on' : ''}`}
                onClick={() => handlePreset(preset)}
                title={`Switch camera to ${preset} view`}
              >
                {preset === 'overview' && <Compass size={11} />}
                {preset === 'aerial' && <Camera size={11} />}
                <span>{preset.charAt(0).toUpperCase() + preset.slice(1)}</span>
              </button>
            ))}
            <button
              type="button"
              className="city3d-icon-btn"
              onClick={() => engineRef.current?.zoomBy(0.82)}
              title="Zoom in (+)"
              aria-label="Zoom in"
            >
              <ZoomIn size={12} />
            </button>
            <button
              type="button"
              className="city3d-icon-btn"
              onClick={() => engineRef.current?.zoomBy(1.2)}
              title="Zoom out (-)"
              aria-label="Zoom out"
            >
              <ZoomOut size={12} />
            </button>
            <button
              type="button"
              className="city3d-icon-btn"
              onClick={() => handlePreset('overview')}
              title="Reset camera (R)"
              aria-label="Reset camera"
            >
              <RefreshCw size={12} />
            </button>
          </div>

          <div className="city3d-hud-group">
            <button
              type="button"
              className="city3d-pill-btn"
              onClick={() => {
                const order: CityTimeMode[] = ['auto', 'day', 'sunset', 'night'];
                const next = order[(order.indexOf(timeMode) + 1) % order.length];
                onChangeTimeMode(next);
              }}
              title="Cycle time of day"
            >
              {timeMode === 'night' ? (
                <Moon size={11} color="#a58cff" />
              ) : timeMode === 'sunset' ? (
                <Sunset size={11} color="#fb923c" />
              ) : (
                <Sun size={11} color="#ffc23d" />
              )}
              <span>{timeMode === 'auto' ? 'Cycle' : timeMode}</span>
            </button>

            <button
              type="button"
              className="city3d-pill-btn"
              onClick={() => {
                const order: CityWeatherMode[] = ['clear', 'overcast', 'rain'];
                const next = order[(order.indexOf(weatherMode) + 1) % order.length];
                onChangeWeather(next);
              }}
              title="Toggle weather"
            >
              <CloudRain size={11} color={weatherMode === 'rain' ? '#5ccbff' : '#a79fd0'} />
              <span>{weatherMode}</span>
            </button>

            <button
              type="button"
              className="city3d-icon-btn"
              onClick={() => setExpanded((e) => !e)}
              title={expanded ? 'Compact 3D viewport' : 'Expand 3D viewport'}
              aria-label={expanded ? 'Compact 3D viewport' : 'Expand 3D viewport'}
            >
              {expanded ? <Minimize2 size={12} /> : <Expand size={12} />}
            </button>
          </div>
        </div>

        {/* Hover label over plot */}
        {hoverTip && hoverDef && (
          <div className="ctip on" style={{ left: hoverTip.x, top: hoverTip.y }}>
            <BuildingIcon id={hoverDef.id} size={13} color="#ffc23d" />
            <span>
              {hoverDef.n} · {hoverCount > 0 ? `${hoverCount} built (Lv ${state.gx?.lvl?.[hoverDef.id] || 1})` : 'Vacant plot'}
            </span>
          </div>
        )}

        {builtTotal === 0 && !selectedData && (
          <span className="dim-hint">
            <Hammer size={13} color="#ffc23d" />
            <span>Tap a 3D plot or build below · Drag to orbit · Scroll to zoom</span>
          </span>
        )}
      </div>

      {/* Real Building Inspector Drawer (opens when a 3D plot is selected) */}
      {selectedData && (
        <div className="city3d-inspector" data-testid="city3d-inspector">
          <div className="city3d-insp-head">
            <div className="city3d-insp-title">
              <span className="city3d-insp-ic" style={{ background: `${selectedData.def.c}26`, color: selectedData.def.c }}>
                <BuildingIcon id={selectedData.def.id} size={18} color={selectedData.def.c} />
              </span>
              <div>
                <b>{selectedData.def.n}</b>
                <small>
                  {CAT_LABEL_BY_ID[selectedData.def.cat] || selectedData.def.cat} · {selectedData.count} owned · Lv {selectedData.lv}/{MAX_BUILDING_LEVEL} (Stage {getVisualUpgradeStage(selectedData.lv)}/5)
                  {selectedData.isQueued ? ` · Building (${selectedData.queueLeftSec}s)` : ''}
                  {selectedData.upgInProgress ? ` · Upgrading (${selectedData.upgLeftSec}s)` : ''}
                </small>
              </div>
            </div>
            <button
              type="button"
              className="city3d-icon-btn"
              onClick={() => onSelectBuilding(null)}
              aria-label="Close building inspector"
            >
              <X size={14} />
            </button>
          </div>

          <div className="city3d-insp-metrics">
            <div>
              <span>Production</span>
              <b style={{ color: '#3fe0b0' }}>
                +{formatRate(selectedData.incPerUnit * Math.max(1, selectedData.count))}/s
              </b>
            </div>
            <div>
              <span>Upkeep</span>
              <b style={{ color: '#ff6fa5' }}>
                -{formatRate(selectedData.maintPerUnit * Math.max(1, selectedData.count))}/s
              </b>
            </div>
            <div>
              <span>Jobs / Grid</span>
              <b>
                {formatNumber(selectedData.jobsPerUnit * Math.max(1, selectedData.count))} ·{' '}
                {selectedData.def.energy >= 0 ? `+${selectedData.def.energy}` : selectedData.def.energy} MW
              </b>
            </div>
            <div>
              <span>GDP Share</span>
              <b style={{ color: '#ffc23d' }}>{selectedData.sharePct.toFixed(1)}%</b>
            </div>
          </div>

          {/* Building Policy Selector */}
          <div className="city3d-insp-policies">
            <span className="city3d-insp-pol-lbl">
              <SlidersHorizontal size={12} color="#a58cff" /> Policy:
            </span>
            {BUILDING_POLICIES.map((pol) => {
              const allowed = isBuildingPolicyAllowedFor(selectedData.def, pol);
              if (!allowed) return null;
              const isActive = selectedData.activePolicyId === pol.id;
              const check = canSetBuildingPolicy(state, selectedData.def.id, pol.id);
              const disabled = !isActive && !check.ok;
              return (
                <button
                  key={pol.id}
                  type="button"
                  disabled={disabled}
                  className={`city3d-pol-chip${isActive ? ' on' : ''}`}
                  title={isActive ? `${pol.desc} (Active)` : `${pol.desc}${check.reason ? ` — ${check.reason}` : ` · ₨ ${formatNumber(pol.applyCost)}`}`}
                  onClick={() => {
                    if (!isActive) onSetBuildingPolicy(selectedData.def.id, pol.id);
                  }}
                >
                  {pol.name}
                  {!isActive && pol.applyCost > 0 ? ` · ₨ ${formatNumber(pol.applyCost)}` : ''}
                </button>
              );
            })}
          </div>

          {(selectedData.rankBlocked || selectedData.buildingsBlocked || selectedData.techBlocked) && (
            <div className="city3d-insp-warn">
              <Shield size={12} />
              <span>
                Requires Rank {selectedData.def.reqRank || 1}, {selectedData.def.reqBuildings || 0} city buildings
                {selectedData.def.reqTech ? `, and ${selectedData.def.reqTech} research` : ''}.
              </span>
            </div>
          )}

          <div className="city3d-insp-actions">
            <button
              type="button"
              className="btn sm gold"
              disabled={!selectedData.buy1Ok}
              onClick={() => onBuyBuilding(selectedData.def.id, 1)}
            >
              <CashCoinIcon size={13} />
              <span>Build +1 (₨ {formatNumber(selectedData.nextCost1)})</span>
            </button>
            <button
              type="button"
              className="btn sm"
              disabled={!selectedData.buy5Ok}
              onClick={() => onBuyBuilding(selectedData.def.id, 5)}
            >
              <span>+5 (₨ {formatNumber(selectedData.nextCost5)})</span>
            </button>
            {selectedData.count > 0 && selectedData.lv < MAX_BUILDING_LEVEL && (
              <button
                type="button"
                className="btn sm mint"
                disabled={!selectedData.canUpgrade}
                title={selectedData.upgReason || `Upgrade to Lv ${selectedData.lv + 1}`}
                onClick={() => onUpgradeBuilding(selectedData.def.id)}
              >
                <span>
                  {selectedData.upgInProgress
                    ? `Upgrading (${selectedData.upgLeftSec}s)`
                    : `Upgrade Lv${selectedData.lv + 1} (₨ ${formatNumber(selectedData.upCost)})`}
                </span>
              </button>
            )}
            {selectedData.count > 0 &&
              (!demolishConfirm ? (
                <button
                  type="button"
                  className="btn sm red"
                  disabled={!selectedData.canDemolish}
                  title={selectedData.canDemolish ? `Demolish 1 (+₨ ${formatNumber(selectedData.refund1)} refund)` : selectedData.demolishReason}
                  onClick={() => setDemolishConfirm(true)}
                >
                  <Trash2 size={12} />
                  <span>Demolish (+₨ {formatNumber(selectedData.refund1)})</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn sm red"
                  onClick={() => {
                    onDemolishBuilding(selectedData.def.id, 1);
                    setDemolishConfirm(false);
                  }}
                >
                  <span>Confirm Demolish</span>
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const City3D = memo(City3DInner, (prev, next) => {
  if (prev.visible !== next.visible || prev.graphics !== next.graphics) {
    return false;
  }
  if (!next.visible) {
    return true;
  }
  if (
    prev.tradeTier !== next.tradeTier ||
    prev.serverOffsetMs !== next.serverOffsetMs ||
    prev.selectedBuildingId !== next.selectedBuildingId ||
    prev.focusRequest !== next.focusRequest ||
    prev.previewLandmarkId !== next.previewLandmarkId ||
    prev.landmarkFocusRequest !== next.landmarkFocusRequest ||
    prev.onSelectBuilding !== next.onSelectBuilding ||
    prev.onBuyBuilding !== next.onBuyBuilding ||
    prev.onUpgradeBuilding !== next.onUpgradeBuilding ||
    prev.onDemolishBuilding !== next.onDemolishBuilding ||
    prev.onSetBuildingPolicy !== next.onSetBuildingPolicy ||
    prev.onChangeTimeMode !== next.onChangeTimeMode ||
    prev.onChangeWeather !== next.onChangeWeather ||
    prev.onPerfStats !== next.onPerfStats
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  if (
    p.b !== n.b ||
    p.gx.lvl !== n.gx.lvl ||
    p.upgQueue !== n.upgQueue ||
    p.cos !== n.cos ||
    p.megaProjects !== n.megaProjects ||
    p.cityTimeMode !== n.cityTimeMode ||
    p.cityWeather !== n.cityWeather ||
    p.milestones !== n.milestones
  ) {
    return false;
  }
  if (next.selectedBuildingId) {
    return (
      Math.floor(p.cash) === Math.floor(n.cash) &&
      p.tech === n.tech &&
      p.rank === n.rank &&
      p.bPolicies === n.bPolicies &&
      p.sub === n.sub &&
      Math.floor((p.t || 0) / 1000) === Math.floor((n.t || 0) / 1000)
    );
  }
  return true;
});
