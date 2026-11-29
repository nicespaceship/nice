import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'module';
import { installViewMocks, loadModule } from './helpers/view-harness.js';

const require = createRequire(import.meta.url);
installViewMocks();

beforeAll(() => {
  loadModule('lib/token-config.js');
  globalThis.VaultView = { MODEL_CATALOG: require('../lib/model-catalog.js').MODEL_CATALOG };
  globalThis.DocsContent = require('../lib/docs-content.js');
  loadModule('views/docs.js');
});

const ModelCatalogList = () => globalThis.VaultView.MODEL_CATALOG;

describe('DocsView AI Models table', () => {
  function rows() {
    const el = document.createElement('div');
    window.location.hash = '#/docs?s=models';
    DocsView.render(el);
    return [...el.querySelectorAll('[data-models-table] tbody tr')].map(tr =>
      [...tr.querySelectorAll('td')].map(td => td.textContent.trim()));
  }

  it('labels each model with the pool that pays for it', () => {
    const byName = Object.fromEntries(rows().map(r => [r[0], r]));
    expect(byName['Gemini 3.5 Flash-Lite'][2]).toBe('Free');
    expect(byName['GPT-6 Luna'][2]).toBe('Standard');
    expect(byName['Claude Sonnet 5.5'][2]).toBe('Claude');
    expect(byName['GPT-6.2 Sol'][2]).toBe('Premium');
  });

  it('has a pool for every catalog model except the free one', () => {
    ModelCatalogList().filter(m => m.id !== 'gemini-2-5-flash')
      .forEach(m => expect(TokenConfig.poolFor(m.id), m.id).toBeTruthy());
  });

  it('fills the notes column from the catalog', () => {
    rows().forEach(r => expect(r[3]).not.toBe(''));
  });
});
