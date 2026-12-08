import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('paper texture backgrounds', () => {
  it('sizes the grain and both wash layers independently', () => {
    const css = readFileSync('src/index.css', 'utf8');
    const sheetRule = css.match(/\.manuscript-sheet\s*\{([^}]+)\}/)?.[1];

    expect(sheetRule).toBeDefined();
    expect(sheetRule).toMatch(/background-size:\s*16px 16px,\s*100% 100%,\s*100% 100%;/);
    expect(sheetRule).toMatch(/background-repeat:\s*repeat,\s*no-repeat,\s*no-repeat;/);
  });
});
