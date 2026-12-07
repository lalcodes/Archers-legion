# Adding a New Sport Module

Archers Legion is built on a **sport-agnostic core**. Core code never references a specific sport by name; instead, it queries the active module from `SportModuleRegistry` / `WebSportRegistry`.

This guide walks through adding a new sport using **Archery** as the worked example.

---

## 1. Create the shared module definition

Create a folder under `packages/shared/src/modules/<sportId>/` (e.g., `packages/shared/src/modules/archery/index.ts`):

```ts
import { z } from 'zod';
import { SportModule, SportTierConfigSchema } from '../contract';

export const archeryModule: SportModule = {
  config: {
    id: 'archery',                 // Must match ^[a-z][a-z0-9_-]{1,31}$
    displayName: 'Archery',
    iconName: 'Target',            // lucide-react icon name
    accentColor: '#0F766E',        // 6-digit hex color
    terminology: {
      playUnitLabel: 'Round',
      playUnitPlural: 'Rounds',
      playUnitDescription: '6 arrows',
      tierLabel: 'Challenge',
      tierPlural: 'Challenges',
    },
    trackingMode: 'played_only',   // 'played_only' | 'scored' | 'timed'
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
    { orderIndex: 0, name: '8M Shoot', ruleText: 'Hit the target cleanly from 8 meters within 6 arrows.' },
    { orderIndex: 1, name: '10M Shoot', ruleText: 'Hit the target cleanly from 10 meters within 6 arrows.' },
    { orderIndex: 2, name: 'Grouping Shoot', ruleText: 'Land arrows inside the marked grouping bars.' },
  ],
};
```

Register it in `packages/shared/src/modules/index.ts`:
```ts
registry.register(archeryModule);
```

## 2. Create the web UI module (optional custom slots)

Create `apps/web/src/modules/<sportId>/index.tsx` wrapping the shared module with any sport-specific React components:

- Never use `dangerouslySetInnerHTML` for `name`, `ruleText`, or module strings—render via JSX text nodes so React escapes all content.
- Register it in `apps/web/src/modules/registry.ts`.

## 3. Firestore path scoping & Security Rules

- All sport data **must** live under `sports/{sportId}/...`.
- Use `sportScopedPath(sportId, ...segments)` from `@archers-legion/shared`; it validates `sportId` and rejects `..`, `/`, or untrimmed segments.
- Seed the sport document `sports/{sportId}` and its initial admin membership in `sports/{sportId}/members/{adminUid}` via `SEED_SPORT_ID=<sportId> npm run seed`.
- Only add Rules under `match /sports/{sportId}/...` if your new sport introduces custom subcollections; standard sessions, check-ins, events, and tournaments require **zero** core or Rules changes.

## 4. Verify

- Run `npm run test:p2b` to verify module validation, namespace isolation, and that core code contains no hard-coded sport branches.
