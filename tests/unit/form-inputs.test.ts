import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// D-028: a daily-goal field with min=50 step=100 rejected the default 1000, so the
// Create New Novel form could not be submitted. Goal and target values come from
// existing books and can be any whole number, so these fields must not use a step grid.
const FORMS = ['src/features/library/LibraryView.tsx', 'src/features/settings/SettingsModal.tsx'];

describe('number fields for goals and targets (D-028)', () => {
  for (const file of FORMS) {
    it(`${file} accepts any saved value`, () => {
      const source = readFileSync(file, 'utf8');
      const inputs = [...source.matchAll(/<input[^>]*type="number"[^>]*>/g)].map((m) => m[0]).filter((tag) => /(target|daily|Goal|Target)/.test(tag));
      expect(inputs.length).toBeGreaterThanOrEqual(2);
      for (const tag of inputs) {
        expect(tag).toContain('step="any"');
        const min = /min=\{(\d+)\}/.exec(tag);
        expect(min ? Number(min[1]) : 0).toBeLessThanOrEqual(1);
      }
    });
  }
});
