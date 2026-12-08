import { describe, expect, it, afterAll } from 'vitest';
import { securityOf } from '../src/http/security.ts';
import { setupApp } from './helpers.ts';

const { app, close } = setupApp();
afterAll(close);

describe('route security scan', () => {
  it('every route declares public, authenticated or a capability', () => {
    const groups = new Map<string, string[]>();
    for (const r of app.routes) {
      if (r.method === 'ALL') continue;
      const key = `${r.method} ${r.path}`;
      const label = securityOf(r.handler);
      groups.set(key, [...(groups.get(key) ?? []), ...(label ? [label] : [])]);
    }
    const unsecured = [...groups].filter(([, labels]) => labels.length === 0).map(([k]) => k);
    expect(groups.size).toBeGreaterThan(5);
    expect(unsecured).toEqual([]);
  });
});
