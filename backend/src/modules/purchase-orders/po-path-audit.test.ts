import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

// Mission Phase B (F2) — the Q3 audit pin (plan §10 / §13
// T-Q3-1), re-confirmed on the Phase B implementation HEAD:
// exactly ONE production purchase-order creation path exists,
// and the supplier-cost engine is consulted only from the two
// modules that path and the RFQ flow use. Phase B's final guard
// adds a second engine call INSIDE po.service.ts (the
// in-transaction re-verification) — the invariant is about
// MODULES and the single creation path, not about call count
// within the owning module. If a future change adds a PO
// creation site or a new engine consumer, this test fails and
// the change must be re-audited before it ships.

const SRC_ROOT = join(__dirname, '..', '..');

function productionFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      productionFiles(full, acc);
    } else if (
      entry.endsWith('.ts') &&
      !entry.endsWith('.test.ts') &&
      !entry.endsWith('.d.ts')
    ) {
      acc.push(full);
    }
  }
  return acc;
}

describe('Q3 audit pin — one PO creation path, one engine, two consuming modules', () => {
  const files = productionFiles(SRC_ROOT);
  const byRel = new Map(files.map((f) => [relative(SRC_ROOT, f).replace(/\\/g, '/'), f]));

  it('purchaseOrder.create( appears in exactly one production file: po.service.ts', () => {
    const hits = [...byRel.entries()]
      .filter(([, full]) => /\.purchaseOrder\.create\s*\(/.test(readFileSync(full, 'utf8')))
      .map(([rel]) => rel);
    expect(hits).toEqual(['modules/purchase-orders/po.service.ts']);
  });

  it('evaluateSupplierCosts is referenced only by its own module, po.service.ts and supplier-rfq.service.ts', () => {
    const hits = [...byRel.entries()]
      .filter(([, full]) => readFileSync(full, 'utf8').includes('evaluateSupplierCosts'))
      .map(([rel]) => rel)
      .sort();
    expect(hits).toEqual([
      'modules/purchase-orders/po.service.ts',
      'modules/supplier-cost/supplier-cost.service.ts',
      'modules/supplier-rfq/supplier-rfq.service.ts',
    ]);
  });
});
