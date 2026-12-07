import React, { memo } from 'react';
import type { EventCrateDef } from '../../game/eventCrates';

interface Crate3DVisualProps {
  crate: Pick<EventCrateDef, 'tierOrder' | 'metalFinish' | 'name'>;
  size?: 'sm' | 'md' | 'lg';
  stage?: 'sealed' | 'shaking' | 'burst' | 'opened';
}

export const Crate3DVisual: React.FC<Crate3DVisualProps> = memo(
  ({ crate, size = 'md', stage = 'sealed' }) => {
    const sizeCls = size === 'sm' ? ' crate3d-stage--sm' : size === 'lg' ? ' crate3d-stage--lg' : '';
    const stageCls =
      stage === 'shaking'
        ? ' crate3d-stage--shaking'
        : stage === 'burst'
          ? ' crate3d-stage--burst'
          : stage === 'opened'
            ? ' crate3d-stage--opened'
            : '';
    return (
      <div
        className={`crate3d-stage crate3d-stage--${crate.metalFinish}${sizeCls}${stageCls}`}
        role="img"
        aria-label={`${crate.name} 3D Crate Tier ${crate.tierOrder}`}
      >
        <div className="crate3d-glow-aura" aria-hidden="true" />
        <div className="crate3d-beams" aria-hidden="true" />
        <div className="crate3d-cube" aria-hidden="true">
          <div className="crate3d-face crate3d-face--side" />
          <div className="crate3d-face crate3d-face--front">
            <div className="crate3d-lock-core">T{crate.tierOrder}</div>
          </div>
          <div className="crate3d-lid" />
        </div>
      </div>
    );
  },
);
