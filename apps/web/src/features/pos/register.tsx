// F2: "Cobrar" button on the order header.
import { can } from '@lubriflow/domain';
import { ORDER_EXTRA_ACTIONS } from '../orders/extensions.tsx';
import { Link } from '../../lib/router.tsx';
import { currentRole } from '../../lib/session.ts';

ORDER_EXTRA_ACTIONS.push(({ order }) => {
  const role = currentRole();
  if (order.status !== 'ready' || !role || !can(role, 'pos.sell')) return null;
  return (
    <Link
      to={`/pos?order=${order.id}`}
      className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white"
      data-testid="charge"
    >
      Cobrar
    </Link>
  );
});
