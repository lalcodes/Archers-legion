import { z } from 'zod';
import { SportModule, SportTierConfigSchema } from '../contract';

export const archeryModule: SportModule = {
  config: {
    id: 'archery',
    displayName: 'Archery',
    iconName: 'Target',
    accentColor: '#0F766E',
    terminology: {
      playUnitLabel: 'Round',
      playUnitPlural: 'Rounds',
      playUnitDescription: '6 arrows',
      tierLabel: 'Challenge',
      tierPlural: 'Challenges',
    },
    trackingMode: 'played_only',
    defaults: {
      roundsPerPlayer: 6,
      tournamentRoundsPerDay: 5,
    },
    features: {
      scoring: false,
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
      name: '8M Shoot',
      ruleText: 'Hit the target cleanly from 8 meters within 6 arrows.',
    },
    {
      orderIndex: 1,
      name: '10M Shoot',
      ruleText: 'Hit the target cleanly from 10 meters within 6 arrows.',
    },
    {
      orderIndex: 2,
      name: 'Grouping Shoot',
      ruleText: 'Land arrows inside the marked grouping bars.',
    },
  ],
};
