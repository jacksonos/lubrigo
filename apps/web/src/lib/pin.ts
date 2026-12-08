// Operator PIN on shared tablets (RN-041): verified offline against the synced argon2id hash,
// with a per-device lockout after N failed attempts.
export type LockState = { fails: number; lockedUntil: number };
export type PinPolicy = { maxAttempts: number; lockMinutes: number };

export type PinOutcome =
  { ok: true } | { ok: false; reason: 'locked'; until: number } | { ok: false; reason: 'wrong'; remaining: number };

export function evaluatePin(
  state: LockState,
  correct: boolean,
  policy: PinPolicy,
  now: number,
): { outcome: PinOutcome; next: LockState } {
  if (state.lockedUntil > now)
    return { outcome: { ok: false, reason: 'locked', until: state.lockedUntil }, next: state };
  if (correct) return { outcome: { ok: true }, next: { fails: 0, lockedUntil: 0 } };
  const fails = state.fails + 1;
  if (fails >= policy.maxAttempts) {
    const until = now + policy.lockMinutes * 60_000;
    return { outcome: { ok: false, reason: 'locked', until }, next: { fails: 0, lockedUntil: until } };
  }
  return {
    outcome: { ok: false, reason: 'wrong', remaining: policy.maxAttempts - fails },
    next: { fails, lockedUntil: 0 },
  };
}

export function isLocked(state: LockState, now: number) {
  return state.lockedUntil > now;
}
