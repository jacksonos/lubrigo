// DNI/RUC lookup adapter. The real provider is chosen later; the mock returns plausible data.
import { isValidDni, isValidRuc } from '@lubriflow/domain';

export type DocLookupResult = { docType: 'DNI' | 'RUC'; docNumber: string; name: string; address?: string } | null;

export interface DocLookupProvider {
  lookup(docType: 'DNI' | 'RUC', docNumber: string): Promise<DocLookupResult>;
}

export class MockDocLookup implements DocLookupProvider {
  async lookup(docType: 'DNI' | 'RUC', docNumber: string): Promise<DocLookupResult> {
    if (docType === 'DNI' ? !isValidDni(docNumber) : !isValidRuc(docNumber)) return null;
    return docType === 'DNI'
      ? { docType, docNumber, name: `PERSONA ${docNumber}` }
      : { docType, docNumber, name: `EMPRESA ${docNumber} S.A.C.`, address: 'Lima' };
  }
}
