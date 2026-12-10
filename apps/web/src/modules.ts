// Feature modules register their routes and navigation (one block per phase).
import { registerModule, registerPublic } from './registry.ts';
import { Reception } from './features/reception/Reception.tsx';
import { Board } from './features/board/Board.tsx';
import { OrderDetail, OrdersList } from './features/orders/OrderDetail.tsx';
import { Vehicles } from './features/vehicles/Vehicles.tsx';
import { Catalog } from './features/catalog/Catalog.tsx';
import { Tracking } from './features/tracking/Tracking.tsx';
import { Pos } from './features/pos/Pos.tsx';
import { Cash } from './features/pos/Cash.tsx';
import { Documents } from './features/pos/Documents.tsx';
import { DocumentView } from './features/pos/DocumentView.tsx';
import './features/pos/register.tsx';

// F1: operations
registerModule(
  [
    { path: '/board', component: Board, cap: 'board.view' },
    { path: '/reception', component: Reception, cap: 'orders.create' },
    { path: '/orders', component: OrdersList, cap: 'board.view' },
    { path: '/orders/:id', component: OrderDetail, cap: 'board.view' },
    { path: '/vehicles', component: Vehicles, cap: 'board.view' },
    { path: '/catalog', component: Catalog, cap: 'catalog.edit' },
  ],
  [
    { to: '/board', label: 'Tablero', cap: 'board.view' },
    { to: '/reception', label: 'Recepción', cap: 'orders.create' },
    { to: '/orders', label: 'Órdenes', cap: 'board.view', match: '/orders' },
    { to: '/vehicles', label: 'Vehículos', cap: 'board.view' },
    { to: '/catalog', label: 'Catálogo', cap: 'catalog.edit' },
  ],
);

// F2: cobro
registerModule(
  [
    { path: '/pos', component: Pos, cap: 'pos.sell' },
    { path: '/cash', component: Cash, cap: 'cash.operate' },
    { path: '/documents', component: Documents, cap: 'pos.sell' },
    { path: '/documents/:id', component: DocumentView, cap: 'pos.sell' },
  ],
  [
    { to: '/pos', label: 'Cobrar', cap: 'pos.sell' },
    { to: '/cash', label: 'Caja', cap: 'cash.operate' },
    { to: '/documents', label: 'Comprobantes', cap: 'pos.sell', match: '/documents' },
  ],
);
registerPublic('/t/:token', Tracking);
