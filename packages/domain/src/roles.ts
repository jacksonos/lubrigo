// Fixed role set and capability matrix (docs/business/actors-and-permissions.md).
export const ROLES = ['OWN', 'MGR', 'CSH', 'OPR'] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { OWN: 4, MGR: 3, CSH: 2, OPR: 1 };

export const CAPABILITIES = {
  'tenant.configure': ['OWN'],
  'branch.manage': ['OWN'],
  'users.manage': ['OWN', 'MGR'],
  'collaborators.manage': ['OWN', 'MGR'],
  'catalog.edit': ['OWN', 'MGR'],
  'customers.write': ['OWN', 'MGR', 'CSH'],
  'orders.create': ['OWN', 'MGR', 'CSH'],
  'orders.assign': ['OWN', 'MGR', 'CSH', 'OPR'],
  'orders.work': ['OWN', 'MGR', 'CSH', 'OPR'],
  'orders.qc': ['OWN', 'MGR', 'CSH', 'OPR'],
  'orders.approveExtra': ['OWN', 'MGR', 'CSH'],
  'orders.cancel': ['OWN', 'MGR'],
  'board.view': ['OWN', 'MGR', 'CSH', 'OPR'],
  'pos.sell': ['OWN', 'MGR', 'CSH'],
  'pos.discountAny': ['OWN', 'MGR'],
  'pos.creditNote': ['OWN', 'MGR'],
  'pos.credit': ['OWN', 'MGR', 'CSH'],
  'cash.operate': ['OWN', 'MGR', 'CSH'],
  'finance.write': ['OWN', 'MGR'],
  'inventory.manage': ['OWN', 'MGR'],
  'attendance.self': ['MGR', 'CSH', 'OPR'],
  'people.monitor': ['OWN', 'MGR'],
  'people.settle': ['OWN', 'MGR'],
  'reports.branch': ['OWN', 'MGR'],
  'reports.tenant': ['OWN'],
} as const satisfies Record<string, readonly Role[]>;

export type Capability = keyof typeof CAPABILITIES;

export function can(role: Role, cap: Capability): boolean {
  return (CAPABILITIES[cap] as readonly Role[]).includes(role);
}

/** RN-040: nobody grants a role above their own; MGR manages only CSH and OPR. */
export function canGrant(granter: Role, target: Role): boolean {
  if (granter === 'OWN') return true;
  if (granter === 'MGR') return target === 'CSH' || target === 'OPR';
  return false;
}

export function outranks(a: Role, b: Role): boolean {
  return RANK[a] > RANK[b];
}
