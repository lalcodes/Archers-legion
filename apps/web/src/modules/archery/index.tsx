import { archeryModule } from '@archers-legion/shared';
import type { WebSportModule } from '../types';

export const archeryWebModule: WebSportModule = {
  base: archeryModule,
  components: {
    UnitSummaryBadge: () => (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.25rem',
          padding: '0.25rem 0.625rem',
          borderRadius: '9999px',
          fontSize: '0.75rem',
          fontWeight: 600,
          backgroundColor: 'rgba(15, 118, 110, 0.12)',
          color: archeryModule.config.accentColor,
        }}
      >
        1 {archeryModule.config.terminology.playUnitLabel} ={' '}
        {archeryModule.config.terminology.playUnitDescription}
      </span>
    ),
    TierRuleDisplay: ({ name, ruleText }) => (
      <div>
        <strong>{name}</strong>
        <p style={{ margin: '0.25rem 0 0', opacity: 0.85 }}>{ruleText}</p>
      </div>
    ),
  },
};
