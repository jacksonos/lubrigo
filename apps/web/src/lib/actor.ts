// Operator identification on shared tablets (RN-041). Lock state is per device and operator.
import { argon2Verify } from 'hash-wasm';
import type { Role } from '@lubriflow/domain';
import { db } from './db.ts';
import { evaluatePin, type LockState, type PinOutcome } from './pin.ts';
import { sessionStore } from './session.ts';

const lockKey = (collaboratorId: string) => `lf.pinlock.${collaboratorId}`;

function readLock(id: string): LockState {
  try {
    return JSON.parse(localStorage.getItem(lockKey(id)) ?? '') as LockState;
  } catch {
    return { fails: 0, lockedUntil: 0 };
  }
}

type CollabRow = { id: string; full_name: string; role: Role; pin_hash: string | null };

async function checkPin(collaboratorId: string, pin: string): Promise<{ row: CollabRow | null; outcome: PinOutcome }> {
  const row = await db.getOptional<CollabRow>(
    'SELECT id, full_name, role, pin_hash FROM collaborator WHERE id = ? AND active = 1',
    [collaboratorId],
  );
  const settings = sessionStore.get().session?.tenant.settings ?? {};
  const policy = {
    maxAttempts: Number(settings.pinMaxAttempts ?? 5),
    lockMinutes: Number(settings.pinLockMinutes ?? 15),
  };
  const state = readLock(collaboratorId);
  let correct = false;
  if (row?.pin_hash && state.lockedUntil <= Date.now()) {
    correct = await argon2Verify({ password: pin, hash: row.pin_hash }).catch(() => false);
  }
  const { outcome, next } = evaluatePin(state, correct, policy, Date.now());
  localStorage.setItem(lockKey(collaboratorId), JSON.stringify(next));
  return { row, outcome };
}

export async function identifyOperator(collaboratorId: string, pin: string): Promise<PinOutcome> {
  const { row, outcome } = await checkPin(collaboratorId, pin);
  if (outcome.ok && row)
    sessionStore.set({ operator: { id: row.id, kind: 'collaborator', name: row.full_name, role: row.role } });
  return outcome;
}

/** Verifies a collaborator PIN offline without changing the current operator (discount approval). */
export async function verifyCollaboratorPin(collaboratorId: string, pin: string): Promise<PinOutcome> {
  return (await checkPin(collaboratorId, pin)).outcome;
}

export function releaseOperator() {
  sessionStore.set({ operator: null });
}
