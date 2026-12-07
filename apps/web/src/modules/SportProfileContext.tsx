import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { SportId, sportScopedPath } from '@archers-legion/shared';
import { defaultWebSportRegistry, WebSportRegistry } from './registry';
import type { WebSportModule } from './types';

interface SportProfileContextValue {
  activeSportId: SportId;
  activeModule: WebSportModule;
  availableModules: WebSportModule[];
  setActiveSportId: (sportId: SportId) => void;
  scopedPath: (...segments: string[]) => string;
}

const SportProfileContext = createContext<SportProfileContextValue | null>(null);

export function SportProfileProvider({
  children,
  registry = defaultWebSportRegistry,
  initialSportId,
}: {
  children: ReactNode;
  registry?: WebSportRegistry;
  initialSportId?: SportId;
}) {
  const availableModules = useMemo(() => registry.list(), [registry]);
  const fallbackModule = useMemo(() => registry.getDefault(), [registry]);

  const [activeSportId, setActiveSportIdState] = useState<SportId>(() => {
    if (initialSportId && registry.get(initialSportId)) {
      return initialSportId;
    }
    return fallbackModule.base.config.id;
  });

  const activeModule = useMemo(
    () => registry.get(activeSportId) ?? fallbackModule,
    [registry, activeSportId, fallbackModule]
  );

  const setActiveSportId = (nextId: SportId) => {
    if (registry.get(nextId)) {
      setActiveSportIdState(nextId);
    }
  };

  const value = useMemo<SportProfileContextValue>(
    () => ({
      activeSportId: activeModule.base.config.id,
      activeModule,
      availableModules,
      setActiveSportId,
      scopedPath: (...segments: string[]) =>
        sportScopedPath(activeModule.base.config.id, ...segments),
    }),
    [activeModule, availableModules]
  );

  return (
    <SportProfileContext.Provider value={value}>
      {children}
    </SportProfileContext.Provider>
  );
}

export function useSportProfile(): SportProfileContextValue {
  const ctx = useContext(SportProfileContext);
  if (!ctx) {
    throw new Error('useSportProfile must be used within a SportProfileProvider');
  }
  return ctx;
}

export function SportProfileSelector() {
  const { activeSportId, availableModules, setActiveSportId } = useSportProfile();

  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
      <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>Sport Profile:</span>
      <select
        aria-label="Sport Profile"
        value={activeSportId}
        onChange={(e) => setActiveSportId(e.target.value as SportId)}
        disabled={availableModules.length <= 1}
        style={{
          padding: '0.375rem 0.625rem',
          borderRadius: '0.5rem',
          border: '1px solid #cbd5e1',
          fontSize: '0.875rem',
        }}
      >
        {availableModules.map((mod) => (
          <option key={mod.base.config.id} value={mod.base.config.id}>
            {mod.base.config.displayName}
          </option>
        ))}
      </select>
    </label>
  );
}
