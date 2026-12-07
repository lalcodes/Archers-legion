import type { ReactNode } from 'react';
import type { SportModule } from '@archers-legion/shared';

export interface WebSportComponents {
  /** Optional custom badge describing the play unit (e.g. "1 Round = 6 arrows"). */
  UnitSummaryBadge?: () => ReactNode;
  /** Renders a challenge/tier rule safely as escaped React text. */
  TierRuleDisplay?: (props: { name: string; ruleText: string }) => ReactNode;
}

export interface WebSportModule {
  readonly base: SportModule;
  readonly components: WebSportComponents;
}
