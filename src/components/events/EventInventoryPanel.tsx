import React, { useState } from 'react';
import {
  EVENT_CONSUMABLE_ITEMS,
  EVENT_CRATES,
  EVENT_CRATES_BY_ID,
  type EventCrateDef,
  type EventCrateId,
} from '../../game/eventCrates';
import type { EventParticipantState } from '../../game/events';
import type { GameState } from '../../game/types';
import { Gift, Package, Sparkles } from '../GameIcons';
import { Crate3DVisual } from './Crate3DVisual';

interface EventInventoryPanelProps {
  state: GameState;
  participant: EventParticipantState | null;
  busyId: string | null;
  isActiveEvent: boolean;
  onInspectOrOpenCrate: (crate: EventCrateDef) => void;
  onUseItem: (itemId: string) => void;
}

export const EventInventoryPanel: React.FC<EventInventoryPanelProps> = ({
  state,
  participant,
  busyId,
  isActiveEvent,
  onInspectOrOpenCrate,
  onUseItem,
}) => {
  const [showAllItems, setShowAllItems] = useState(false);

  const unopenedCrates = EVENT_CRATES.filter((c) => {
    const qty = Math.max(
      participant?.crates?.[c.id] || 0,
      state.eventCrates?.[c.id] || 0,
    );
    return qty > 0;
  });

  const itemEntries = EVENT_CONSUMABLE_ITEMS.map((def) => {
    const qty = Math.max(
      0,
      Math.floor(
        participant?.inventory?.[def.id] ?? state.eventInventory?.[def.id] ?? 0,
      ),
    );
    return { def, qty };
  });

  const visibleItems = showAllItems
    ? itemEntries
    : itemEntries.filter((e) => e.qty > 0);

  const crateHistory = participant?.crateHistory || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Unopened 3D Crates Vault */}
      <div className="winter-ev-glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <h4 style={{ margin: 0, font: '800 15px/1.2 var(--d)' }}>
            <Gift size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            Event Crate Vault ({unopenedCrates.reduce((s, c) => s + Math.max(participant?.crates?.[c.id] || 0, state.eventCrates?.[c.id] || 0), 0)} Ready)
          </h4>
          <span style={{ fontSize: 11.5, color: '#93c5fd' }}>
            Server-verified RNG · Inspect odds anytime
          </span>
        </div>

        {unopenedCrates.length === 0 ? (
          <p style={{ margin: 0, fontSize: 12, color: '#bae6fd' }}>
            No unopened crates in your vault right now. Reach milestones (500–40,000 pts) and claim crate rewards above to open them here!
          </p>
        ) : (
          <div className="winter-ev-grid-2">
            {unopenedCrates.map((crate) => {
              const qty = Math.max(
                participant?.crates?.[crate.id] || 0,
                state.eventCrates?.[crate.id] || 0,
              );
              return (
                <div key={crate.id} className="crate3d-tier-card">
                  <Crate3DVisual crate={crate} size="sm" stage="sealed" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
                      <strong style={{ fontSize: 14 }}>{crate.name}</strong>
                      <span className="winter-ev-badge">×{qty}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#bae6fd', margin: '3px 0 8px' }}>
                      {crate.rarity} · {crate.shortTheme}
                    </div>
                    <button
                      type="button"
                      className="winter-ev-btn"
                      data-testid={`vault-open-${crate.id}`}
                      onClick={() => onInspectOrOpenCrate(crate)}
                    >
                      <Sparkles size={13} /> Open 3D Crate
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Functional Inventory Consumables */}
      <div className="winter-ev-glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <div>
            <h4 style={{ margin: 0, font: '800 15px/1.2 var(--d)' }}>
              <Package size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
              Functional Event Inventory ({itemEntries.reduce((s, e) => s + e.qty, 0)} Items Owned)
            </h4>
            <p style={{ margin: '3px 0 0', fontSize: 11.5, color: '#bae6fd' }}>
              Every item applies an immediate, server-verified gameplay effect to your economy, queues, infrastructure, or production.
            </p>
          </div>
          <button
            type="button"
            className="winter-ev-btn winter-ev-btn--ghost"
            onClick={() => setShowAllItems((v) => !v)}
          >
            {showAllItems ? 'Show Owned Only' : `Inspect All ${EVENT_CONSUMABLE_ITEMS.length} Catalog Items`}
          </button>
        </div>

        {visibleItems.length === 0 ? (
          <p style={{ margin: 0, fontSize: 12, color: '#bae6fd' }}>
            You have no unused consumable items right now. Open any of the 10 Event Crates to earn Repair Kits, Queue Accelerators, Supply Drops, Upgrade Vouchers, and Civic Charters.
          </p>
        ) : (
          <div className="winter-ev-grid-2">
            {visibleItems.map(({ def, qty }) => {
              const isBusy = busyId === `use_${def.id}`;
              return (
                <div
                  key={def.id}
                  className="winter-ev-table-row"
                  style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <span className="winter-ev-badge" style={{ marginBottom: 4 }}>
                        {def.category}
                      </span>
                      <div style={{ fontWeight: 800, fontSize: 13.5 }}>{def.name}</div>
                    </div>
                    <span className="winter-ev-badge">Qty: {qty}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: '#cfe9ff', lineHeight: 1.4 }}>{def.description}</div>
                  <div style={{ fontSize: 11, color: '#93c5fd', lineHeight: 1.35 }}>
                    <b>Condition:</b> {def.usageCondition}
                    {def.durationSec ? ` · Duration: ${Math.round(def.durationSec / 60)}m` : ''}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="winter-ev-btn"
                      data-testid={`use-item-${def.id}`}
                      disabled={qty <= 0 || isBusy || !isActiveEvent}
                      onClick={() => onUseItem(def.id)}
                    >
                      {isBusy ? 'Activating…' : qty > 0 ? 'Use Item' : 'None Owned'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Crate Opening History */}
      {crateHistory.length > 0 && (
        <div className="winter-ev-glass-card">
          <h4 style={{ margin: '0 0 8px', font: '800 15px/1.2 var(--d)' }}>
            Recent Crate Openings ({crateHistory.length})
          </h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {crateHistory.slice(0, 12).map((h) => {
              const crateDef = EVENT_CRATES_BY_ID.get(h.crateId as EventCrateId);
              return (
                <div key={h.txId} className="winter-ev-table-row">
                  <div style={{ fontSize: 12 }}>
                    <b>{crateDef?.name || h.crateId}</b> → {h.dropLabel}
                    <div style={{ fontSize: 11, color: '#93c5fd' }}>
                      {new Date(h.openedAtMs).toUTCString()}
                    </div>
                  </div>
                  <span className="winter-ev-badge">
                    {h.diamondsGranted > 0
                      ? `+${h.diamondsGranted} Diamonds`
                      : h.cashGranted > 0
                        ? `+$${h.cashGranted.toLocaleString('en-US')}`
                        : 'Opened'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
