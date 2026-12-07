import { describe, it, expect } from 'vitest';
import {
  evaluateTournamentAttempts,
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
      name: 'passing final tier sets completed even if rounds remain',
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
      expectedStatus: 'completed',
    },
    {
      name: 'attempt after completed is rejected',
      totalRoundsPerDay: 5,
      targetDate: day1,
      history: [
        { tierId: 't1', date: day1, result: 'pass' },
        { tierId: 't2', date: day1, result: 'pass' },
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
      name: 'multi-day carry-over resets daily rounds on day 2 while keeping tier 2',
      totalRoundsPerDay: 1,
      targetDate: day2,
      history: [{ tierId: 't1', date: day1, result: 'pass' }],
      candidate: { tierId: 't2', date: day2, result: 'pass' },
      expectedValid: true,
      expectedTierId: 't3',
      expectedRoundsLeft: 0,
      expectedStatus: 'out_of_rounds_today',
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
