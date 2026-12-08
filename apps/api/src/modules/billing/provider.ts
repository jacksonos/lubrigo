// BillingProvider adapter (supuesto OQ-004): the real PSE plugs in behind this interface.
export type BillingDocument = {
  tenantRuc: string;
  docType: 'boleta' | 'factura' | 'nc_b' | 'nc_f';
  series: string;
  number: number;
  issueDate: string; // ISO
  customer: { docType: 'DNI' | 'RUC' | 'NONE'; docNumber: string | null; name: string };
  lines: { description: string; qty: number; unitPriceCents: number; totalCents: number }[];
  totalCents: number;
  baseCents: number;
  igvCents: number;
  modifies?: { series: string; number: number; reason: string };
};

export type BillingResult =
  | { status: 'accepted'; cdr: string; observations?: string[] }
  | { status: 'rejected'; code: string; message: string }
  | { status: 'transient_error'; message: string };

export interface BillingProvider {
  readonly name: string;
  send(doc: BillingDocument): Promise<BillingResult>;
}

/** Simulated PSE for development and tests. Rejects totals of exactly S/ 0.13 to exercise the flow. */
export class MockBillingProvider implements BillingProvider {
  readonly name = 'mock';
  async send(doc: BillingDocument): Promise<BillingResult> {
    if (doc.totalCents === 13) return { status: 'rejected', code: '2017', message: 'Simulated rejection' };
    return { status: 'accepted', cdr: `MOCK-CDR-${doc.series}-${doc.number}` };
  }
}
