import { describe, expect, it } from 'vitest';
import { evaluatePin, type LockState } from './pin.ts';

const policy = { maxAttempts: 3, lockMinutes: 15 };

describe('PIN lockout (RN-041, AC-F0-06)', () => {
  it('locks after N wrong attempts and unlocks after the lock period', () => {
    let s: LockState = { fails: 0, lockedUntil: 0 };
    const now = 1_000_000;
    const r1 = evaluatePin(s, false, policy, now);
    s = r1.next;
    expect(r1.outcome).toEqual({ ok: false, reason: 'wrong', remaining: 2 });
    s = evaluatePin(s, false, policy, now).next;
    const r3 = evaluatePin(s, false, policy, now);
    s = r3.next;
    expect(r3.outcome).toMatchObject({ ok: false, reason: 'locked' });
    // Even the right PIN is refused while locked.
    expect(evaluatePin(s, true, policy, now + 60_000).outcome).toMatchObject({ reason: 'locked' });
    expect(evaluatePin(s, true, policy, now + 16 * 60_000).outcome).toEqual({ ok: true });
  });

  it('a correct PIN resets the failure counter', () => {
    const s = evaluatePin({ fails: 2, lockedUntil: 0 }, true, policy, 0).next;
    expect(s).toEqual({ fails: 0, lockedUntil: 0 });
  });
});
