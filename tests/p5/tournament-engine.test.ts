import { describe, it, expect } from 'vitest';
import {
  calculateTournamentAttemptCounts,
  calculateTournamentPassedChallengeCount,
  calculateTournamentScoreCents,
  CreateTournamentInputSchema,
  evaluateTournamentAttempts,
  formatTournamentScore,
  TournamentAttemptInput,
} from '@archers-legion/shared';

const tiers = [
  { id: 't1', orderIndex: 0 },
  { id: 't2', orderIndex: 1 },
  { id: 't3', orderIndex: 2 },
];

describe('P5: Tournament Engine Table-Driven State Transitions', () => {
  const day1 = '2026-12-07';
  const day2 = '2026-12-08';

  it.each<{
    name: string;
    totalRoundsPerDay: number;
    targetDate: string;
    history: TournamentAttemptInput[];
    candidate: TournamentAttemptInput;
    expectedValid: boolean;
    expectedTierId?: string;
    expectedRoundsLeft?: number;
    expectedStatus?: string;
  }>([
    {
      name: 'pass on tier 1 promotes to tier 2 and consumes 1 round',
      totalRoundsPerDay: 2,
      targetDate: day1,
      history: [],
      candidate: { tierId: 't1', date: day1, result: 'pass' },
      expectedValid: true,
      expectedTierId: 't2',
      expectedRoundsLeft: 1,
      expectedStatus: 'active',
    },
    {
      name: 'fail on tier 1 keeps tier 1 and consumes 1 round',
      totalRoundsPerDay: 2,
      targetDate: day1,
      history: [],
      candidate: { tierId: 't1', date: day1, result: 'fail' },
      expectedValid: true,
      expectedTierId: 't1',
      expectedRoundsLeft: 1,
      expectedStatus: 'active',
    },
    {
      name: 'consuming last daily round sets out_of_rounds_today',
      totalRoundsPerDay: 2,
      targetDate: day1,
      history: [{ tierId: 't1', date: day1, result: 'pass' }],
      candidate: { tierId: 't2', date: day1, result: 'fail' },
      expectedValid: true,
      expectedTierId: 't2',
      expectedRoundsLeft: 0,
      expectedStatus: 'out_of_rounds_today',
    },
    {
      name: 'attempt when roundsLeftToday == 0 is rejected',
      totalRoundsPerDay: 1,
      targetDate: day1,
      history: [{ tierId: 't1', date: day1, result: 'fail' }],
      candidate: { tierId: 't1', date: day1, result: 'pass' },
      expectedValid: false,
    },
    {
      name: 'wrong-tier attempt is rejected',
      totalRoundsPerDay: 3,
      targetDate: day1,
      history: [],
      candidate: { tierId: 't2', date: day1, result: 'pass' },
      expectedValid: false,
    },
    {
      name: 'passing the final challenge with rounds remaining keeps that challenge active',
      totalRoundsPerDay: 5,
      targetDate: day1,
      history: [
        { tierId: 't1', date: day1, result: 'pass' },
        { tierId: 't2', date: day1, result: 'pass' },
      ],
      candidate: { tierId: 't3', date: day1, result: 'pass' },
      expectedValid: true,
      expectedTierId: 't3',
      expectedRoundsLeft: 2,
      expectedStatus: 'active',
    },
    {
      name: 'attempt after completed is rejected',
      totalRoundsPerDay: 5,
      targetDate: day1,
      history: [
        { tierId: 't1', date: day1, result: 'pass' },
        { tierId: 't2', date: day1, result: 'pass' },
        { tierId: 't3', date: day1, result: 'fail' },
        { tierId: 't3', date: day1, result: 'fail' },
        { tierId: 't3', date: day1, result: 'pass' },
      ],
      candidate: { tierId: 't3', date: day1, result: 'pass' },
      expectedValid: false,
    },
    {
      name: 'attempt_undo restores previous tier and daily round',
      totalRoundsPerDay: 2,
      targetDate: day1,
      history: [{ tierId: 't1', date: day1, result: 'pass' }],
      candidate: { tierId: 't2', date: day1, result: 'attempt_undo' },
      expectedValid: true,
      expectedTierId: 't1',
      expectedRoundsLeft: 2,
      expectedStatus: 'active',
    },
    {
      name: 'multi-day carry-over resets daily rounds and completes on the exhausted final tier',
      totalRoundsPerDay: 1,
      targetDate: day2,
      history: [{ tierId: 't1', date: day1, result: 'pass' }],
      candidate: { tierId: 't2', date: day2, result: 'pass' },
      expectedValid: true,
      expectedTierId: 't3',
      expectedRoundsLeft: 0,
      expectedStatus: 'completed',
    },
  ])('$name', (tc) => {
    const res = evaluateTournamentAttempts(
      tiers,
      tc.totalRoundsPerDay,
      tc.targetDate,
      tc.history,
      tc.candidate
    );
    expect(res.valid).toBe(tc.expectedValid);
    if (tc.expectedValid && res.valid) {
      expect(res.state.currentTierId).toBe(tc.expectedTierId);
      expect(res.state.roundsLeftToday).toBe(tc.expectedRoundsLeft);
      expect(res.state.status).toBe(tc.expectedStatus);
    }
  });
});

describe('Tournament attempt-based score calculation', () => {
  const scoreTiers = [
    { id: 'first', points: 5 },
    { id: 'last', points: 2.5 },
    { id: 'third', points: 3.5 },
  ];

  it('scores each passed challenge once, ignores fails, and reverses only the latest attempt', () => {
    const attempts = [
      { tierId: 'first', result: 'pass' as const, rejected: false },
      { tierId: 'last', result: 'pass' as const, rejected: false },
      { tierId: 'last', result: 'fail' as const, rejected: false },
      { tierId: 'last', result: 'attempt_undo' as const, rejected: false },
      { tierId: 'last', result: 'pass' as const, rejected: false },
      { tierId: 'third', result: 'pass' as const, rejected: true },
    ];
    const score = calculateTournamentScoreCents(attempts, scoreTiers);
    expect(score).toBe(750n);
    expect(formatTournamentScore(score)).toBe('7.5');
    expect(calculateTournamentAttemptCounts(attempts)).toEqual({ passedCount: 3, failedCount: 0 });
    expect(calculateTournamentPassedChallengeCount(attempts)).toBe(2);
  });

  it('formats zero and exact decimal totals without floating point artifacts', () => {
    expect(formatTournamentScore(calculateTournamentScoreCents([], scoreTiers))).toBe('0');
    expect(formatTournamentScore(calculateTournamentScoreCents([
      { tierId: 'first', result: 'pass', rejected: false },
      { tierId: 'last', result: 'pass', rejected: false },
    ], scoreTiers))).toBe('7.5');
  });

  it('defaults missing challenge points to zero and rejects more than two decimals', () => {
    const base = {
      name: 'Cup',
      date: '2026-12-08',
      totalRoundsPerDay: 1,
      tiers: [{ name: 'Final', ruleText: 'Pass the challenge.' }],
    };
    expect(CreateTournamentInputSchema.parse(base).tiers[0].points).toBe(0);
    expect(CreateTournamentInputSchema.safeParse({
      ...base,
      tiers: [{ ...base.tiers[0], points: 1.234 }],
    }).success).toBe(false);
  });
});
