/** Budget: the result of `export_results` and `save_setup` says where the file is and what it holds, never the rows (SPEC §7.7, §10). */
import { rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { session } from '../support/session';
import { FULL_TOOLS } from '../support/tools';
import { copyOfDifferential, ORDERS_SETUP } from '../support/writes';

const cleanup: string[] = [];
afterEach(() => {
  for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the result of a write is small', () => {
  it('is a few lines of text and a flat structured result, however many differences the run has', async () => {
    const dir = copyOfDifferential();
    cleanup.push(dir);
    const s = session([dir], {}, FULL_TOOLS);
    const run = await s.compare({ setup: { ...ORDERS_SETUP } });
    for (const out of [await s.exportResults({ run_id: run.structured.run_id! }), await s.exportResults({ run_id: run.structured.run_id!, format: 'json' }), s.saveSetup({ setup: { ...ORDERS_SETUP } })]) {
      expect(out.text.split('\n').length).toBeLessThan(12);
      expect(out.text.length).toBeLessThan(1_500);
      expect(JSON.stringify(out.structured).length).toBeLessThan(1_500);
      expect(Object.values(out.structured).some((v) => Array.isArray(v))).toBe(false);
    }
  });
});
