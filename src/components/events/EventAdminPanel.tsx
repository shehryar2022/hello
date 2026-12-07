import React, { useEffect, useState } from 'react';
import {
  fetchEventAdminAuditOnline,
  runEventAdminActionOnline,
  saveEventAdminOnline,
} from '../../firebase/api';
import {
  createDefaultWinterFestivalConfig,
  simulateEventEconomyImpact,
  WEEKLY_WINNER_BUDDY_COINS,
  WINTER_FESTIVAL_DURATION_MS,
  type EventAuditLogEntry,
  type EventConfig,
  type EventEconomySimulationResult,
  type EventSuspiciousEntry,
} from '../../game/events';
import { AlertTriangle, CheckCircle2, Play, RefreshCw, ShieldAlert } from '../GameIcons';

interface EventAdminPanelProps {
  selectedEvent: EventConfig;
  onEventUpdated: (ev: EventConfig) => void;
  onToast: (msg: string) => void;
}

function toIsoDateTimeLocal(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16);
}

export const EventAdminPanel: React.FC<EventAdminPanelProps> = ({
  selectedEvent,
  onEventUpdated,
  onToast,
}) => {
  const [draft, setDraft] = useState<EventConfig>(selectedEvent);
  const [sim, setSim] = useState<EventEconomySimulationResult>(() =>
    simulateEventEconomyImpact(selectedEvent),
  );
  const [auditLog, setAuditLog] = useState<EventAuditLogEntry[]>([]);
  const [suspicious, setSuspicious] = useState<EventSuspiciousEntry[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(selectedEvent);
    setSim(simulateEventEconomyImpact(selectedEvent));
  }, [selectedEvent]);

  const loadAudit = async () => {
    setBusy(true);
    const res = await fetchEventAdminAuditOnline(draft.id);
    setBusy(false);
    if (!res.ok) {
      onToast(res.error || 'Unable to load admin audit.');
      return;
    }
    if (res.auditLog) setAuditLog(res.auditLog);
    if (res.suspicious) setSuspicious(res.suspicious);
    if (res.simulation) setSim(res.simulation);
  };

  useEffect(() => {
    void loadAudit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.id]);

  const handleRunLocalSim = () => {
    const nextSim = simulateEventEconomyImpact(draft);
    setSim(nextSim);
    onToast(
      nextSim.status === 'blocked'
        ? `Simulation blocked: ${nextSim.errors[0]}`
        : `Simulation ${nextSim.status.toUpperCase()} · Inflation index +${nextSim.estimatedInflationPct}%`,
    );
  };

  const handleSave = async () => {
    setBusy(true);
    const res = await saveEventAdminOnline(draft);
    setBusy(false);
    if (!res.ok || !res.event) {
      if (res.simulation) setSim(res.simulation);
      onToast(res.error || 'Failed to save event.');
      return;
    }
    setDraft(res.event);
    if (res.simulation) setSim(res.simulation);
    onEventUpdated(res.event);
    onToast(`Saved '${res.event.title}' (${res.event.status}).`);
    void loadAudit();
  };

  const handleLifecycle = async (
    action: 'publish' | 'pause' | 'resume' | 'close' | 'finalize_week',
    weekIndex?: number,
  ) => {
    setBusy(true);
    const res = await runEventAdminActionOnline({
      eventId: draft.id,
      action,
      ...(weekIndex ? { weekIndex, forceFinalize: true } : {}),
    });
    setBusy(false);
    if (!res.ok) {
      if (res.simulation) setSim(res.simulation);
      onToast(res.error || 'Admin action failed.');
      return;
    }
    if (res.event) {
      setDraft(res.event);
      onEventUpdated(res.event);
    }
    if (res.simulation) setSim(res.simulation);
    onToast(
      action === 'finalize_week'
        ? `Week ${weekIndex} finalized (${res.winner?.winnerUsername || 'no winner'}).`
        : `Event updated (${action}).`,
    );
    void loadAudit();
  };

  const handleNewSeasonalDraft = () => {
    const startMs = Date.now() + 86_400_000;
    const base = createDefaultWinterFestivalConfig(startMs);
    const newId = `season_event_${new Date(startMs).toISOString().slice(0, 10).replace(/-/g, '')}`;
    const next: EventConfig = {
      ...base,
      id: newId,
      title: 'CETY Spring Prosperity Season',
      subtitle: 'Reusable 30-day seasonal campaign generated from event infrastructure.',
      theme: 'seasonal_classic',
      status: 'draft',
      published: false,
      startAtMs: startMs,
      endAtMs: startMs + WINTER_FESTIVAL_DURATION_MS,
    };
    setDraft(next);
    setSim(simulateEventEconomyImpact(next));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="winter-ev-glass-card">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
          <div>
            <h3 style={{ margin: 0, font: '800 16px/1.2 var(--d)' }}>Administrator Event Studio</h3>
            <p style={{ margin: '4px 0 0', font: '500 12px/1.4 var(--b)', color: '#bae6fd' }}>
              Create, simulate, schedule, pause, or close 30-day seasonal events with automatic economy safety gating.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="winter-ev-btn winter-ev-btn--ghost" onClick={handleNewSeasonalDraft}>
              + New Reusable Draft
            </button>
            <button type="button" className="winter-ev-btn winter-ev-btn--ghost" disabled={busy} onClick={loadAudit}>
              <RefreshCw size={14} /> Refresh Audit
            </button>
          </div>
        </div>

        <div className="winter-ev-grid-2" style={{ marginTop: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Event ID</span>
            <input
              value={draft.id}
              onChange={(e) => setDraft({ ...draft, id: e.target.value.replace(/[^a-zA-Z0-9_-]/g, '') })}
              style={{ padding: '8px 10px', borderRadius: 10, background: 'rgba(6,18,36,0.8)', color: '#fff', border: '1px solid rgba(186,230,253,0.3)' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Event Title</span>
            <input
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              style={{ padding: '8px 10px', borderRadius: 10, background: 'rgba(6,18,36,0.8)', color: '#fff', border: '1px solid rgba(186,230,253,0.3)' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Start UTC</span>
            <input
              type="datetime-local"
              value={toIsoDateTimeLocal(draft.startAtMs)}
              onChange={(e) => {
                const startMs = Date.parse(`${e.target.value}:00.000Z`);
                if (Number.isFinite(startMs)) {
                  setDraft({
                    ...draft,
                    startAtMs: startMs,
                    endAtMs: draft.enforceExact30Days ? startMs + WINTER_FESTIVAL_DURATION_MS : draft.endAtMs,
                  });
                }
              }}
              style={{ padding: '8px 10px', borderRadius: 10, background: 'rgba(6,18,36,0.8)', color: '#fff', border: '1px solid rgba(186,230,253,0.3)' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>End UTC ({draft.enforceExact30Days ? 'Locked 30 Days' : 'Custom'})</span>
            <input
              type="datetime-local"
              disabled={draft.enforceExact30Days}
              value={toIsoDateTimeLocal(draft.endAtMs)}
              onChange={(e) => {
                const endMs = Date.parse(`${e.target.value}:00.000Z`);
                if (Number.isFinite(endMs)) setDraft({ ...draft, endAtMs: endMs });
              }}
              style={{ padding: '8px 10px', borderRadius: 10, background: 'rgba(6,18,36,0.8)', color: '#fff', border: '1px solid rgba(186,230,253,0.3)' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Coin Budget Cap / Player</span>
            <input
              type="number"
              value={draft.economyBudget.maxCoinsPerPlayer}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  economyBudget: {
                    ...draft.economyBudget,
                    maxCoinsPerPlayer: Math.max(0, Number(e.target.value) || 0),
                  },
                })
              }
              style={{ padding: '8px 10px', borderRadius: 10, background: 'rgba(6,18,36,0.8)', color: '#fff', border: '1px solid rgba(186,230,253,0.3)' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span>Diamond Budget Cap / Player</span>
            <input
              type="number"
              value={draft.economyBudget.maxDiamondsPerPlayer}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  economyBudget: {
                    ...draft.economyBudget,
                    maxDiamondsPerPlayer: Math.max(0, Number(e.target.value) || 0),
                  },
                })
              }
              style={{ padding: '8px 10px', borderRadius: 10, background: 'rgba(6,18,36,0.8)', color: '#fff', border: '1px solid rgba(186,230,253,0.3)' }}
            />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          <button type="button" className="winter-ev-btn winter-ev-btn--ghost" onClick={handleRunLocalSim}>
            <Play size={14} /> Run Safety Simulator
          </button>
          <button type="button" className="winter-ev-btn" disabled={busy || sim.status === 'blocked'} onClick={handleSave}>
            Save Config
          </button>
          <button type="button" className="winter-ev-btn" disabled={busy || sim.status === 'blocked'} onClick={() => handleLifecycle('publish')}>
            Publish Live
          </button>
          <button type="button" className="winter-ev-btn winter-ev-btn--ghost" disabled={busy} onClick={() => handleLifecycle('pause')}>
            Pause
          </button>
          <button type="button" className="winter-ev-btn winter-ev-btn--ghost" disabled={busy} onClick={() => handleLifecycle('resume')}>
            Resume
          </button>
          <button type="button" className="winter-ev-btn winter-ev-btn--ghost" disabled={busy} onClick={() => handleLifecycle('close')}>
            Close Event
          </button>
        </div>
      </div>

      <div className="winter-ev-glass-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          {sim.status === 'blocked' ? (
            <AlertTriangle size={16} color="#fb7185" />
          ) : (
            <CheckCircle2 size={16} color="#34d399" />
          )}
          <strong style={{ fontSize: 13.5 }}>
            Economy Safety Simulator: {sim.status.toUpperCase()} · Inflation Index +{sim.estimatedInflationPct}%
          </strong>
        </div>
        <div style={{ fontSize: 12, color: '#cfe9ff', lineHeight: 1.5 }}>
          Total Achievable Points: <b>{sim.totalPossiblePoints.toLocaleString('en-US')}</b> (Grand Milestone:{' '}
          {sim.grandRewardPointsRequired.toLocaleString('en-US')}) · Max Coins/Player:{' '}
          <b>${sim.maxCoinsPerPlayer.toLocaleString('en-US')}</b> · Max Diamonds/Player:{' '}
          <b>{sim.maxDiamondsPerPlayer}</b> · Weekly Winner Fixed Pool:{' '}
          <b>{WEEKLY_WINNER_BUDDY_COINS} BC × 4 weeks = {sim.totalWeeklyWinnerBuddyCoins} BC</b>
        </div>
        {sim.errors.length > 0 && (
          <div style={{ marginTop: 8, color: '#fda4af', fontSize: 12 }}>
            {sim.errors.map((err, i) => (
              <div key={i}>• {err}</div>
            ))}
          </div>
        )}
      </div>

      <div className="winter-ev-grid-2">
        <div className="winter-ev-glass-card">
          <h4 style={{ margin: '0 0 8px', font: '800 14px/1.2 var(--d)' }}>Flagged Activity ({suspicious.length})</h4>
          {suspicious.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: '#bae6fd' }}>No exploit alerts recorded.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {suspicious.slice(0, 8).map((s) => (
                <div key={s.id} className="winter-ev-table-row">
                  <div style={{ fontSize: 11.5 }}>
                    <div>
                      <ShieldAlert size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                      <b>{s.code}</b> · {s.uid.slice(0, 10)}
                    </div>
                    <div style={{ color: '#bae6fd' }}>{s.detail}</div>
                  </div>
                  {!s.resolved && (
                    <button
                      type="button"
                      className="winter-ev-btn winter-ev-btn--ghost"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        await runEventAdminActionOnline({
                          eventId: draft.id,
                          action: 'resolve_suspicious',
                          entryId: s.id,
                        });
                        setBusy(false);
                        void loadAudit();
                      }}
                    >
                      Resolve
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="winter-ev-glass-card">
          <h4 style={{ margin: '0 0 8px', font: '800 14px/1.2 var(--d)' }}>Admin Audit Log ({auditLog.length})</h4>
          {auditLog.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: '#bae6fd' }}>No audit entries yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {auditLog.slice(0, 8).map((a) => (
                <div key={a.id} className="winter-ev-table-row">
                  <div style={{ fontSize: 11.5 }}>
                    <b>{a.action}</b> — {a.summary}
                    <div style={{ color: '#93c5fd', fontSize: 10.5 }}>
                      {new Date(a.createdAtMs).toUTCString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
