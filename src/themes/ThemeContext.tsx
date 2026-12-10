import React, { createContext, useContext } from 'react';
import { resolveThemeDesignSystem } from '../game/cosmetics';
import type { GameThemeId, ThemeDesignSystemId } from '../game/types';

const ThemeSystemContext = createContext<ThemeDesignSystemId>('default');

export const ThemeSystemProvider: React.FC<{
  themeId: GameThemeId;
  children: React.ReactNode;
}> = ({ themeId, children }) => {
  const systemId = resolveThemeDesignSystem(themeId);
  return (
    <ThemeSystemContext.Provider value={systemId}>
      {children}
    </ThemeSystemContext.Provider>
  );
};

export function useThemeDesignSystem(): ThemeDesignSystemId {
  return useContext(ThemeSystemContext);
}
