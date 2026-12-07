import { z } from 'zod';
import { SportId, SportIdSchema } from '../schemas/auth';

/**
 * Tracking mode for play units.
 * Sports can track units as `played_only` (played / not played), `scored`, or `timed`.
 */
export const TrackingModeSchema = z.enum(['played_only', 'scored', 'timed']);
export type TrackingMode = z.infer<typeof TrackingModeSchema>;

export const SportTerminologySchema = z.object({
  playUnitLabel: z.string().trim().min(1).max(24),
  playUnitPlural: z.string().trim().min(1).max(24),
  playUnitDescription: z.string().trim().min(1).max(60),
  tierLabel: z.string().trim().min(1).max(24),
  tierPlural: z.string().trim().min(1).max(24),
});
export type SportTerminology = z.infer<typeof SportTerminologySchema>;

export const SportFeaturesSchema = z.object({
  scoring: z.boolean(),
  tiers: z.boolean(),
});
export type SportFeatures = z.infer<typeof SportFeaturesSchema>;

export const SportDefaultsSchema = z.object({
  roundsPerPlayer: z.number().int().min(1).max(100),
  tournamentRoundsPerDay: z.number().int().min(1).max(100),
});
export type SportDefaults = z.infer<typeof SportDefaultsSchema>;

export const SportModuleConfigSchema = z.object({
  id: SportIdSchema,
  displayName: z.string().trim().min(1).max(40),
  iconName: z.string().trim().min(1).max(40),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Accent color must be a 6-digit hex color'),
  terminology: SportTerminologySchema,
  trackingMode: TrackingModeSchema,
  defaults: SportDefaultsSchema,
  features: SportFeaturesSchema,
});
export type SportModuleConfig = z.infer<typeof SportModuleConfigSchema>;

export const SportTierConfigSchema = z.object({
  orderIndex: z.number().int().min(0).max(50),
  name: z.string().trim().min(1).max(60),
  ruleText: z.string().trim().min(1).max(240),
});
export type SportTierConfig = z.infer<typeof SportTierConfigSchema>;

export interface SportModule {
  readonly config: SportModuleConfig;
  readonly schemas: {
    readonly tier: typeof SportTierConfigSchema;
    readonly sessionNotes: z.ZodType<string | undefined>;
  };
  readonly defaultTiers: readonly SportTierConfig[];
}

/**
 * Constructs a Firestore path strictly scoped under `sports/{sportId}/...`.
 * Rejects path traversal (`..`), slashes inside segments, or invalid sportIds
 * so a sport module can never address paths outside its own namespace.
 */
export function sportScopedPath(sportId: SportId, ...segments: string[]): string {
  const validSportId = SportIdSchema.parse(sportId);
  for (const seg of segments) {
    if (!seg || seg.includes('/') || seg.includes('..') || seg.trim() !== seg) {
      throw new Error(`Invalid sport-scoped path segment: "${seg}"`);
    }
  }
  return segments.length === 0
    ? `sports/${validSportId}`
    : `sports/${validSportId}/${segments.join('/')}`;
}

/**
 * Validates a sport module definition safely without throwing.
 */
export function validateSportModule(
  candidate: unknown
): { ok: true; module: SportModule } | { ok: false; error: string } {
  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, error: 'Module must be an object.' };
  }

  const mod = candidate as Partial<SportModule>;
  const configResult = SportModuleConfigSchema.safeParse(mod.config);
  if (!configResult.success) {
    return {
      ok: false,
      error: `Invalid module config: ${configResult.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
    };
  }

  if (!mod.schemas || typeof mod.schemas.tier?.safeParse !== 'function') {
    return { ok: false, error: 'Module must provide Zod schemas.' };
  }

  const tiersResult = z.array(SportTierConfigSchema).safeParse(mod.defaultTiers ?? []);
  if (!tiersResult.success) {
    return {
      ok: false,
      error: `Invalid defaultTiers: ${tiersResult.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ')}`,
    };
  }

  return {
    ok: true,
    module: {
      config: configResult.data,
      schemas: mod.schemas,
      defaultTiers: tiersResult.data,
    },
  };
}
