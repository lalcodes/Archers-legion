import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  archeryModule,
  createDefaultSportRegistry,
  SportModule,
  SportModuleRegistry,
  SportTierConfigSchema,
  sportScopedPath,
  validateSportModule,
} from '@archers-legion/shared';

const stubSecondSport: SportModule = {
  config: {
    id: 'badminton_stub',
    displayName: 'Badminton (Test Stub)',
    iconName: 'Award',
    accentColor: '#2563EB',
    terminology: {
      playUnitLabel: 'Set',
      playUnitPlural: 'Sets',
      playUnitDescription: '21 points',
      tierLabel: 'Ladder',
      tierPlural: 'Ladders',
    },
    trackingMode: 'scored',
    defaults: {
      roundsPerPlayer: 3,
      tournamentRoundsPerDay: 4,
    },
    features: {
      scoring: true,
      tiers: true,
    },
  },
  schemas: {
    tier: SportTierConfigSchema,
    sessionNotes: z.string().trim().max(500).optional(),
  },
  defaultTiers: [
    {
      orderIndex: 0,
      name: 'Division B',
      ruleText: 'Win best of 3 sets to 21 points.',
    },
  ],
};

describe('P2b: Sport Module System & Security', () => {
  it('ships Archery as the default module with expected terminology and flags', () => {
    const registry = createDefaultSportRegistry();
    const active = registry.getDefault();

    expect(active).toBeDefined();
    expect(active!.config.id).toBe('archery');
    expect(active!.config.terminology.playUnitLabel).toBe('Round');
    expect(active!.config.terminology.playUnitDescription).toBe('6 arrows');
    expect(active!.config.terminology.tierLabel).toBe('Challenge');
    expect(active!.config.trackingMode).toBe('played_only');
    expect(active!.config.features).toEqual({ scoring: false, tiers: true });
    expect(active!.defaultTiers.length).toBeGreaterThanOrEqual(3);
  });

  it('registers a stub second sport without any core changes and isolates namespaces', () => {
    const registry = createDefaultSportRegistry();
    registry.register(stubSecondSport);

    expect(registry.list().map((m) => m.config.id)).toEqual([
      'archery',
      'badminton_stub',
    ]);

    const archery = registry.require('archery');
    const stub = registry.require('badminton_stub');

    expect(archery.config.terminology.playUnitLabel).toBe('Round');
    expect(stub.config.terminology.playUnitLabel).toBe('Set');

    expect(sportScopedPath(archery.config.id, 'sessions', 's1')).toBe(
      'sports/archery/sessions/s1'
    );
    expect(sportScopedPath(stub.config.id, 'sessions', 's1')).toBe(
      'sports/badminton_stub/sessions/s1'
    );
  });

  it('prevents path traversal or escaping sports/{sportId} namespace', () => {
    expect(() => sportScopedPath('archery', '..', 'other_sport')).toThrow();
    expect(() => sportScopedPath('archery', 'sessions/../../users')).toThrow();
    expect(() => sportScopedPath('Archery' as string, 'sessions')).toThrow();
    expect(() => sportScopedPath('archery', '')).toThrow();
  });

  it('fails safely on malformed module configs', () => {
    const registry = new SportModuleRegistry();

    const badId = validateSportModule({
      ...archeryModule,
      config: { ...archeryModule.config, id: 'INVALID SPORT!' },
    });
    expect(badId.ok).toBe(false);

    const badColor = registry.tryRegister({
      ...archeryModule,
      config: { ...archeryModule.config, accentColor: 'red' },
    });
    expect(badColor.ok).toBe(false);

    const badDefaults = registry.tryRegister({
      ...archeryModule,
      config: {
        ...archeryModule.config,
        defaults: { roundsPerPlayer: 0, tournamentRoundsPerDay: -1 },
      },
    });
    expect(badDefaults.ok).toBe(false);

    const missingSchemas = registry.tryRegister({
      config: archeryModule.config,
    });
    expect(missingSchemas.ok).toBe(false);
    expect(registry.list()).toHaveLength(0);
  });

  it('ensures core files have no hard-coded sport names or dangerouslySetInnerHTML', () => {
    const coreFiles = [
      'packages/shared/src/modules/contract.ts',
      'packages/shared/src/modules/registry.ts',
      'apps/web/src/modules/SportProfileContext.tsx',
      'apps/web/src/main.tsx',
    ];

    for (const relPath of coreFiles) {
      const content = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(content.toLowerCase()).not.toContain('archery');
      expect(content).not.toContain('dangerouslySetInnerHTML');
    }
  });
});
