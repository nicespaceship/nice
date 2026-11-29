/**
 * PromptPanel on Space (#/space): the prompt goes to the selected model
 * cards, each answering in its own thread. Pinned here:
 *   - only the selected models are called, each with its own thread,
 *   - replies come back tagged with the model that wrote them,
 *   - one failing model (a 402) doesn't touch the others,
 *   - the "To …" label replaces the model dropdown on Space only,
 *   - conversations from before cards load onto the right cards,
 *   - comparisons saved before cards still render on the monitor,
 *   - nice-ai's non-stream `content` array is flattened to text.
 * Mounted via the same _buildDOM() seam as the model-dropdown tests; the
 * nice-ai edge function is a mocked fetch.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { installViewMocks, loadModule } from './helpers/view-harness.js';

const __dir = dirname(fileURLToPath(import.meta.url));

installViewMocks({
  sb: {
    _key: 'anon-key',
    client: {
      supabaseUrl: 'https://sb.test',
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
    },
  },
});
loadModule('lib/blueprint-utils.js');
loadModule('lib/llm-config.js');
loadModule('lib/token-config.js');
// model-catalog.js is UMD: hide `module` so it assigns the browser global.
new Function('module', 'self', readFileSync(resolve(__dir, '../lib/model-catalog.js'), 'utf-8'))(undefined, globalThis);
loadModule('lib/own-keys.js');
loadModule('lib/space-cards.js');
loadModule('lib/llm-activity.js');
loadModule('views/prompt-panel.js');

globalThis.CoreReactor = { init() {}, setState() {} };
globalThis.CoreVoice = { stop() {}, isSpeaking: () => false, isMuted: () => false, canSpeak: () => false, getConfig: () => null };

const ENABLED = { 'gemini-2-5-flash': true, 'grok-4-3': true, 'deepseek-v4-flash': true, 'claude-4-6-sonnet': true, 'nice-auto': true };

let calls;
// nice-ai stand-in: answers per model; DeepSeek's pool is empty.
function mockNiceAi() {
  calls = [];
  globalThis.fetch = vi.fn(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    if (body.prompt_only) {
      return { ok: true, status: 200, json: async () => ({ system: 'THEME PROMPT for ' + body.provider }) };
    }
    if (body.model === 'deepseek-v4-flash') {
      return { ok: false, status: 402, text: async () => JSON.stringify({ error: 'Your Standard pool is empty.', code: 'insufficient_tokens' }) };
    }
    return {
      ok: true, status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ content: [{ type: 'text', text: `Answer from ${body.model}` }] }),
    };
  });
}

const settled = () => vi.waitFor(() => { if (SpaceCards.busy()) throw new Error('still answering'); });

// What the user does: type into the panel and press Enter.
function send(text) {
  const input = document.getElementById('nice-ai-input');
  input.value = text;
  PromptPanel._send();
}
const monitorOpen = () => document.querySelector('.app-main').classList.contains('monitor-active');

beforeEach(() => {
  PromptPanel.destroy();
  // The shell the panel mounts into: the view and the monitor overlay.
  document.body.innerHTML = '<div class="app-main"><div class="app-view-content" id="app-view"></div>'
    + '<div class="nice-monitor" id="nice-monitor"><button id="nice-monitor-back"></button><div id="nice-monitor-content"></div></div></div>';
  localStorage.setItem('sb-test-auth-token', '{"access_token":"tok"}');
  globalThis.LLM_MODELS = [];
  globalThis.LLM_PROVIDERS = [];
  globalThis.Subscription = { isPro: () => true, getAddons: () => [], handleBillingError: vi.fn() };
  State.set('enabled_models', ENABLED);
  history.replaceState(null, '', '#/space');
  mockNiceAi();
  PromptPanel._buildDOM();
  PromptPanel._reload();
});
afterEach(() => {
  delete globalThis.LLM_MODELS;
  delete globalThis.LLM_PROVIDERS;
  delete globalThis.Subscription;
  delete globalThis.fetch;
});

describe('Sending to the selected cards', () => {
  it('sends to the free model alone by default', async () => {
    PromptPanel._sendToCards('Name my bakery');
    await settled();
    expect(calls.map(c => c.model)).toEqual(['gemini-2-5-flash']);
    const msgs = PromptPanel.messages();
    expect(msgs[0]).toMatchObject({ role: 'user', text: 'Name my bakery', to: ['gemini-2-5-flash'] });
    expect(msgs[1]).toMatchObject({ role: 'assistant', text: 'Answer from gemini-2-5-flash', modelId: 'gemini-2-5-flash', model: 'Gemini 3.5 Flash-Lite' });
  });

  it('sends only to the selected models, in parallel, and tags each reply', async () => {
    SpaceCards.toggle('grok-4-3');
    PromptPanel._sendToCards('Name my bakery');
    expect(SpaceCards.live('gemini-2-5-flash')).toBeTruthy();
    expect(SpaceCards.live('grok-4-3')).toBeTruthy();
    await settled();
    expect(calls.map(c => c.model).sort()).toEqual(['gemini-2-5-flash', 'grok-4-3']);
    const replies = PromptPanel.messages().filter(m => m.role === 'assistant');
    expect(replies.map(m => [m.modelId, m.text]).sort()).toEqual([
      ['gemini-2-5-flash', 'Answer from gemini-2-5-flash'],
      ['grok-4-3', 'Answer from grok-4-3'],
    ]);
  });

  it('gives each model its own thread as history', async () => {
    SpaceCards.toggle('grok-4-3');
    PromptPanel._sendToCards('First');
    await settled();
    SpaceCards.toggle('gemini-2-5-flash'); // Grok alone now
    PromptPanel._sendToCards('Second');
    await settled();
    SpaceCards.toggle('gemini-2-5-flash');
    calls = [];
    PromptPanel._sendToCards('Third');
    await settled();
    const sent = Object.fromEntries(calls.map(c => [c.model, c.messages.map(m => m.role + ':' + JSON.stringify(m.content))]));
    expect(sent['grok-4-3']).toHaveLength(5);
    expect(sent['gemini-2-5-flash']).toHaveLength(3);
    expect(sent['gemini-2-5-flash'].join(' ')).not.toContain('Second');
    expect(sent['gemini-2-5-flash'][1]).toBe('assistant:"Answer from gemini-2-5-flash"');
  });

  it('keeps one failing model on its own card', async () => {
    SpaceCards.toggle('grok-4-3');
    SpaceCards.toggle('deepseek-v4-flash');
    PromptPanel._sendToCards('Name my bakery');
    await settled();
    const replies = PromptPanel.messages().filter(m => m.role === 'assistant');
    const byModel = Object.fromEntries(replies.map(m => [m.modelId, m]));
    expect(byModel['gemini-2-5-flash'].error).toBeUndefined();
    expect(byModel['grok-4-3'].text).toBe('Answer from grok-4-3');
    expect(byModel['deepseek-v4-flash']).toMatchObject({ error: true, billing: true, text: 'Your Standard pool is empty.' });
    expect(Subscription.handleBillingError).toHaveBeenCalledWith(expect.objectContaining({ code: 'insufficient_tokens' }));
    // The failed exchange stays out of DeepSeek's next history.
    expect(SpaceCards.historyFor(PromptPanel.messages(), 'deepseek-v4-flash')).toEqual([]);
  });

  it("tells a card it can't read an attached image without calling it", async () => {
    globalThis.LLM_MODELS = ModelCatalog.MODEL_CATALOG;
    SpaceCards.toggle('grok-4-3');
    PromptPanel._sendToCards('What is in this photo?', [{ kind: 'image', dataUrl: 'data:image/png;base64,AA', mimeType: 'image/png', name: 'shop.png' }]);
    await settled();
    expect(calls.map(c => c.model)).toEqual(['gemini-2-5-flash']);
    const grok = PromptPanel.messages().find(m => m.modelId === 'grok-4-3');
    expect(grok).toMatchObject({ error: true });
    expect(grok.text).toContain("can't read images");
  });

  it('retries a failed card with the same prompt, alone', async () => {
    let n = 0;
    globalThis.fetch = vi.fn(async (url, init) => {
      calls.push(JSON.parse(init.body));
      return ++n === 1
        ? { ok: false, status: 500, text: async () => JSON.stringify({ error: 'Provider timed out' }) }
        : { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Crumb Theory' }] }) };
    });
    State.set('user', { id: 'u1' });
    PromptPanel._sendToCards('Name my bakery');
    await settled();
    expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ error: true, text: 'Provider timed out' });
    expect(PromptPanel.retryCard('gemini-2-5-flash')).toBe(true);
    await settled();
    const msgs = PromptPanel.messages();
    expect(msgs.map(m => m.text)).toEqual(['Name my bakery', 'Crumb Theory']);
    expect(calls[1].model).toBe('gemini-2-5-flash');
    expect(calls[1].messages.map(m => m.role)).toEqual(['user']);
    expect(PromptPanel.retryCard('gemini-2-5-flash')).toBe(false);
  });

  it('retries a failed card while another card is still answering', async () => {
    let releaseGrok;
    let geminiCalls = 0;
    globalThis.fetch = vi.fn((url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (body.model === 'grok-4-3') return new Promise(r => { releaseGrok = r; });
      return Promise.resolve(++geminiCalls === 1
        ? { ok: false, status: 500, text: async () => JSON.stringify({ error: 'Provider blew up' }) }
        : { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Gemini on retry' }] }) });
    });
    State.set('user', { id: 'u1' });
    SpaceCards.toggle('grok-4-3');
    PromptPanel._sendToCards('Name my bakery');
    await vi.waitFor(() => expect(PromptPanel.messages().some(m => m.error)).toBe(true));
    expect(SpaceCards.live('grok-4-3')).toBeTruthy();
    expect(PromptPanel.retryCard('gemini-2-5-flash')).toBe(true);
    await vi.waitFor(() => expect(PromptPanel.messages().slice(-1)[0].text).toBe('Gemini on retry'));
    // Grok is still out, so the panel stays locked.
    expect(document.getElementById('nice-ai-send').disabled).toBe(true);
    expect(PromptPanel.retryCard('grok-4-3')).toBe(false);
    releaseGrok({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Grok, late' }] }) });
    await settled();
    expect(document.getElementById('nice-ai-send').disabled).toBe(false);
  });

  it('asks for the files rather than retry a reloaded prompt without them', async () => {
    let n = 0;
    globalThis.fetch = vi.fn(async (url, init) => {
      calls.push(JSON.parse(init.body));
      return ++n === 1
        ? { ok: false, status: 500, text: async () => JSON.stringify({ error: 'x' }) }
        : { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'ok' }] }) };
    });
    State.set('user', { id: 'u1' });
    PromptPanel._sendToCards('summarize this file', [{ name: 'notes.txt', kind: 'text', mimeType: 'text/plain', text: 'SECRET-PAYLOAD-123' }]);
    await settled();
    expect(JSON.stringify(calls[0].messages)).toContain('SECRET-PAYLOAD-123');
    // A reload keeps the file's name, not the file.
    PromptPanel._reload();
    expect(PromptPanel.messages()[0].attachmentPlaceholders).toEqual([{ name: 'notes.txt', mimeType: 'text/plain', kind: 'text' }]);
    expect(PromptPanel.retryCard('gemini-2-5-flash')).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('does not retry for a signed-out visitor', async () => {
    globalThis.fetch = vi.fn(async (url, init) => {
      calls.push(JSON.parse(init.body));
      return { ok: false, status: 500, text: async () => JSON.stringify({ error: 'Provider blew up' }) };
    });
    PromptPanel._sendToCards('Name my bakery');
    await settled();
    State.set('user', null);
    expect(PromptPanel.retryCard('gemini-2-5-flash')).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('raises one billing toast for cards that share an empty pool', async () => {
    globalThis.fetch = vi.fn(async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (body.model === 'gemini-2-5-flash') {
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'ok' }] }) };
      }
      return { ok: false, status: 402, text: async () => JSON.stringify({ error: 'Your Standard pool is empty.', code: 'insufficient_tokens' }) };
    });
    SpaceCards.toggle('grok-4-3');
    SpaceCards.toggle('deepseek-v4-flash');
    PromptPanel._sendToCards('Name my bakery');
    await settled();
    expect(PromptPanel.messages().filter(m => m.billing).map(m => m.modelId).sort()).toEqual(['deepseek-v4-flash', 'grok-4-3']);
    expect(Subscription.handleBillingError).toHaveBeenCalledTimes(1);
  });

  it('raises one toast for a plan problem shared by models in different pools', async () => {
    globalThis.fetch = vi.fn(async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (body.model === 'gemini-2-5-flash') {
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'ok' }] }) };
      }
      return { ok: false, status: 402, text: async () => JSON.stringify({ error: 'Upgrade to NICE Pro to use this model.', code: 'subscription_required' }) };
    });
    Subscription.getAddons = () => ['claude'];
    SpaceCards.toggle('grok-4-3');          // standard pool
    SpaceCards.toggle('claude-4-6-sonnet'); // claude pool
    PromptPanel._sendToCards('Name my bakery');
    await settled();
    expect(PromptPanel.messages().filter(m => m.billing)).toHaveLength(2);
    expect(Subscription.handleBillingError).toHaveBeenCalledTimes(1);
  });

  it('reads a card reply aloud once, not again when the monitor opens', async () => {
    CoreVoice.canSpeak = () => true;
    CoreVoice.speak = vi.fn();
    try {
      PromptPanel._sendToCards('Name my bakery');
      await settled();
      await vi.waitFor(() => expect(CoreVoice.speak).toHaveBeenCalledTimes(1));
      PromptPanel.toggle();
      expect(monitorOpen()).toBe(true);
      expect(CoreVoice.speak).toHaveBeenCalledTimes(1);
    } finally {
      CoreVoice.canSpeak = () => false;
      delete CoreVoice.speak;
    }
  });

  it('drops a reply still on its way when a guided flow takes over', async () => {
    let release;
    globalThis.fetch = vi.fn(() => new Promise(r => { release = r; }));
    PromptPanel._sendToCards('Slow one');
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    PromptPanel.startFlow({ steps: [{ key: 'name', question: 'What is your business called?' }] });
    expect(SpaceCards.busy()).toBe(false);
    release({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'late' }] }) });
    await new Promise(r => setTimeout(r, 0));
    expect(PromptPanel.messages().map(m => m.text)).toEqual(['What is your business called?']);
    PromptPanel.cancelFlow();
  });

  it('ends a card that fails to start and unlocks the panel', async () => {
    const setLive = SpaceCards.setLive;
    SpaceCards.setLive = () => { throw new Error('Card could not start'); };
    try {
      PromptPanel._sendToCards('Name my bakery');
    } finally { SpaceCards.setLive = setLive; }
    expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ modelId: 'gemini-2-5-flash', error: true, text: 'Card could not start' });
    expect(document.getElementById('nice-ai-send').disabled).toBe(false);
    expect(calls).toHaveLength(0);
  });

  describe('NICE sends still out when a new chat opens', () => {
    const btn = () => document.getElementById('nice-ai-send');
    const tick = () => new Promise(r => setTimeout(r, 0));
    let releaseCard;
    beforeEach(() => {
      State.set('user', { id: 'u1' });
      localStorage.setItem(Utils.KEYS.mcShip, 's1');
      State.set('spaceships', [{ id: 's1', slot_assignments: { 0: 'a1' } }]);
      State.set('agents', [{ id: 'a1', name: 'Scout', config: {} }]);
      globalThis.Blueprints = { getAgent: (id) => (id === 'a1' ? { id: 'a1', name: 'Scout', config: {} } : null) };
      releaseCard = [];
      globalThis.fetch = vi.fn((url, init) => new Promise(r => {
        calls.push(JSON.parse(init.body));
        const n = calls.length;
        releaseCard.push(() => r({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Answer for call ' + n }] }) }));
      }));
    });
    afterEach(() => { delete globalThis.Blueprints; delete globalThis.ShipLog; delete globalThis.AgentExecutor; });

    it('drops an agent answer that comes back late, and keeps the card call holding the panel', async () => {
      let scoutDone;
      globalThis.ShipLog = { execute: vi.fn(() => new Promise(r => { scoutDone = () => r({ content: 'Scout result', agent: 'Scout' }); })) };
      send('@Scout find leads');
      expect(btn().disabled).toBe(true);
      PromptPanel._reload();                 // the sidebar's New chat
      expect(btn().disabled).toBe(false);
      send('Name my bakery');                // card call 1 out
      expect(btn().disabled).toBe(true);
      scoutDone();                           // the old agent answers now
      await tick();
      expect(btn().disabled).toBe(true);     // the card still holds the panel
      expect(PromptPanel.messages().some(m => m.text === 'Scout result')).toBe(false);
      send('Again');                         // blocked: nothing overlaps call 1
      expect(calls).toHaveLength(1);
      releaseCard[0]();
      await settled();
      expect(btn().disabled).toBe(false);
      const t = SpaceCards.threads(PromptPanel.messages())['gemini-2-5-flash'];
      expect(t.map(ex => [ex.ask.text, ex.replies.map(r => r.text)])).toEqual([['Name my bakery', ['Answer for call 1']]]);
    });

    it('starts a fresh agent conversation instead of sending into the old one', async () => {
      const first = { send: vi.fn(() => new Promise(r => { first.finish = () => r({ text: 'Old agent reply', done: true }); })) };
      const second = { send: vi.fn(async () => ({ text: 'New agent reply', done: true })) };
      const controllers = [first, second];
      globalThis.AgentExecutor = { converse: vi.fn(() => controllers.shift()) };
      State.set('agents', [{ id: 'a1', name: 'Scout', config: { tools: ['web-search'] } }]);
      globalThis.Blueprints = { getAgent: (id) => (id === 'a1' ? { id: 'a1', name: 'Scout', config: { tools: ['web-search'] } } : null) };
      send('@Scout find leads');
      PromptPanel._reload();
      send('@Scout try again');
      await vi.waitFor(() => expect(PromptPanel.messages().some(m => m.text === 'New agent reply')).toBe(true));
      expect(AgentExecutor.converse).toHaveBeenCalledTimes(2);
      expect(first.send).toHaveBeenCalledTimes(1);
      first.finish();
      await tick();
      expect(PromptPanel.messages().some(m => m.text === 'Old agent reply')).toBe(false);
      expect(btn().disabled).toBe(false);
    });

    it('aborts NICE\'s direct reply and drops what it brings back', async () => {
      history.replaceState(null, '', '#/crew'); // no project: NICE answers directly
      let signal;
      globalThis.fetch = vi.fn((url, init) => { signal = init.signal; calls.push(JSON.parse(init.body)); return new Promise(() => {}); });
      send('What is a good bakery name?');
      await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
      localStorage.setItem(Utils.KEYS.aiMessages, '[]'); // what New chat writes first
      PromptPanel._reload();
      expect(signal.aborted).toBe(true);
      await tick();
      expect(PromptPanel.messages()).toEqual([]);
      expect(btn().disabled).toBe(false);
    });

    const newChat = () => { localStorage.setItem(Utils.KEYS.aiMessages, '[]'); PromptPanel._reload(); };
    const stored = () => JSON.parse(localStorage.getItem(Utils.KEYS.aiMessages) || '[]');

    it('drops an auto-mission result that lands after a new chat, whichever way the run ends', async () => {
      const db = SB.db;
      SB.db = () => ({ create: async (row) => ({ id: 'm1', ...row }), get: async () => null, list: async () => [] });
      const runs = [];
      globalThis.MissionRunner = { run: vi.fn(() => new Promise((res, rej) => runs.push({ res, rej }))), _isCaptainAgent: () => false };
      try {
        send('Write me a tagline');
        await vi.waitFor(() => expect(MissionRunner.run).toHaveBeenCalledTimes(1));
        newChat();
        expect(btn().disabled).toBe(false);
        runs[0].res({ content: 'Old chat mission result' });
        await tick();
        expect(PromptPanel.messages()).toEqual([]);
        expect(stored()).toEqual([]);

        send('Write me a slogan');
        await vi.waitFor(() => expect(MissionRunner.run).toHaveBeenCalledTimes(2));
        newChat();
        runs[1].rej(new Error('Old chat mission failed'));
        await tick();
        expect(PromptPanel.messages()).toEqual([]);
        expect(stored()).toEqual([]);
        expect(btn().disabled).toBe(false);
      } finally {
        SB.db = db;
        delete globalThis.MissionRunner;
      }
    });

    it("takes the old send's thinking line off the monitor and closes it", async () => {
      let scoutDone;
      globalThis.ShipLog = { execute: vi.fn(() => new Promise(r => { scoutDone = () => r({ content: 'Scout result', agent: 'Scout' }); })) };
      send('@Scout find leads');
      expect(monitorOpen()).toBe(true);
      expect(document.getElementById('monitor-thinking')).not.toBeNull();
      newChat();
      expect(document.getElementById('monitor-thinking')).toBeNull();
      expect(monitorOpen()).toBe(false);
      expect(document.getElementById('nice-monitor-content').textContent.trim()).toBe('');
      scoutDone();
      await tick();
      expect(monitorOpen()).toBe(false);
      expect(btn().disabled).toBe(false);
    });

    it('keeps the reply still on its way when the open chat is opened again', async () => {
      let scoutDone;
      globalThis.ShipLog = { execute: vi.fn(() => new Promise(r => { scoutDone = () => r({ content: 'Scout result', agent: 'Scout' }); })) };
      send('@Scout find leads');
      history.replaceState(null, '', '#/ship');
      PromptPanel._showConversation({ current: true }); // the sidebar, on the active chat
      expect(location.hash).toBe('#/space');
      expect(btn().disabled).toBe(true);
      expect(monitorOpen()).toBe(true);
      expect(document.getElementById('monitor-thinking')).not.toBeNull();
      scoutDone();
      await tick();
      expect(PromptPanel.messages().slice(-1)[0].text).toBe('Scout result');
      expect(stored().slice(-1)[0].text).toBe('Scout result');
      expect(btn().disabled).toBe(false);
    });

    it('shows the open chat as it stands when it is opened again', async () => {
      globalThis.ShipLog = { execute: vi.fn(async () => ({ content: 'Scout result', agent: 'Scout' })) };
      send('@Scout find leads');
      await vi.waitFor(() => expect(btn().disabled).toBe(false));
      // Back to the cards: they answer without redrawing the monitor.
      document.querySelector('.app-main').classList.remove('monitor-active');
      globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Rise & Co.' }] }) }));
      send('Name my bakery');
      await settled();
      history.replaceState(null, '', '#/ship');
      PromptPanel._showConversation({ current: true });
      const text = document.getElementById('nice-monitor-content').textContent;
      expect(monitorOpen()).toBe(true);
      expect(text).toContain('Scout result');
      expect(text).toContain('Name my bakery');
      expect(text).toContain('Rise & Co.');
    });

    it("declines an old agent's approvals once a new chat opens, and stops the agent", async () => {
      let opts;
      globalThis.AgentExecutor = { converse: vi.fn((bp, o) => { opts = o; return { send: () => new Promise(() => {}) }; }) };
      const bp = { id: 'a1', name: 'Scout', config: { tools: ['gmail_send'] } };
      State.set('agents', [bp]);
      globalThis.Blueprints = { getAgent: (id) => (id === 'a1' ? bp : null) };
      send('@Scout email the team');
      const asked = opts.onApprovalNeeded({ tool: 'gmail_send', input: { to: 'team@example.com' } });
      expect(document.querySelector('#nice-monitor-content .monitor-approval')).not.toBeNull();
      expect(opts.shouldStop()).toBe(false);
      newChat();
      // The prompt waiting on the monitor is declined and goes...
      await expect(asked).resolves.toBe(false);
      expect(document.querySelector('.monitor-approval')).toBeNull();
      // ...and one the agent asks later is declined without showing.
      await expect(opts.onApprovalNeeded({ tool: 'gmail_send', input: {} })).resolves.toBe(false);
      expect(document.querySelector('.monitor-approval')).toBeNull();
      expect(opts.shouldStop()).toBe(true);
      expect(PromptPanel.messages()).toEqual([]);
      expect(btn().disabled).toBe(false);
    });

    it("runs none of an old direct reply's remaining commands after a new chat", async () => {
      history.replaceState(null, '', '#/crew'); // no project: NICE answers directly
      const releases = [];
      const run = vi.fn((input) => new Promise(r => releases.push(() => r({ ok: true, msg: 'Created ' + input.title }))));
      ToolRegistry.register({ id: 'create-mission', name: 'Create Mission', execute: run });
      globalThis.fetch = vi.fn(async () => ({
        ok: true, status: 200, headers: { get: () => 'application/json' },
        json: async () => ({ content: [{ type: 'text', text: 'Sure. [EXEC: create_mission | First] [EXEC: create_mission | Second]' }] }),
      }));
      try {
        send('Please queue a mission called First for me now');
        // Review mode: the first command asks on the monitor and runs once approved.
        await vi.waitFor(() => expect(document.getElementById('monitor-approve')).not.toBeNull());
        document.getElementById('monitor-approve').click();
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
        expect(btn().disabled).toBe(true);
        newChat();
        expect(btn().disabled).toBe(false);
        releases[0]();
        await tick();
        expect(run).toHaveBeenCalledTimes(1);                         // the second never runs
        expect(document.querySelector('.monitor-approval')).toBeNull(); // nor asks
        expect(PromptPanel.messages()).toEqual([]);
        expect(stored()).toEqual([]);
      } finally {
        ToolRegistry.deregister('create-mission');
      }
    });

    it("never lets a finished ship chat's late progress relabel the next send", async () => {
      State.set('spaceships', [{ id: 's1', name: 'Falcon', slot_assignments: { 0: 'a1' } }]);
      const db = SB.db;
      SB.db = () => ({ create: async (row) => ({ id: 'r1', ...row }), get: async () => ({ status: 'completed', result: 'All quiet.' }), list: async () => [] });
      let progress;
      globalThis.MissionRunner = { _isCaptainAgent: () => false, run: vi.fn(async (id, o) => { progress = o.onDispatchProgress; return { status: 'completed' }; }) };
      try {
        send('@Falcon status report');
        await vi.waitFor(() => expect(btn().disabled).toBe(false));
        expect(PromptPanel.messages().slice(-1)[0].text).toBe('All quiet.');
        globalThis.ShipLog = { execute: vi.fn(() => new Promise(() => {})) };
        send('@Scout find leads');
        progress({ label: 'Routing to the crew…' }); // the old run reports late
        expect(document.querySelector('#monitor-thinking .monitor-thinking-label').textContent).toBe('Thinking…');
      } finally {
        SB.db = db;
        delete globalThis.MissionRunner;
      }
    });

    // "Show full chat" on Space, or any other redraw of the monitor.
    const redraw = () => { document.querySelector('.app-main').classList.remove('monitor-active'); PromptPanel.toggle(); };

    it('keeps a waiting approval through a redraw of the monitor', async () => {
      let opts, finish;
      globalThis.AgentExecutor = { converse: vi.fn((bp, o) => { opts = o; return { send: () => new Promise(r => { finish = r; }) }; }) };
      const bp = { id: 'a1', name: 'Scout', config: { tools: ['gmail_send'] } };
      State.set('agents', [bp]);
      globalThis.Blueprints = { getAgent: (id) => (id === 'a1' ? bp : null) };
      send('@Scout email the team');
      const asked = opts.onApprovalNeeded({ tool: 'gmail_send', input: { to: 'team@example.com' } });
      redraw();
      expect(monitorOpen()).toBe(true);
      expect(document.querySelectorAll('#nice-monitor-content .monitor-approval')).toHaveLength(1);
      expect(document.getElementById('nice-monitor-content').lastElementChild.classList.contains('monitor-approval')).toBe(true);
      document.getElementById('monitor-approve').click();
      await expect(asked).resolves.toBe(true);
      finish({ text: 'Emailed the team.', done: true });
      await tick();
      expect(PromptPanel.messages().slice(-1)[0].text).toBe('Emailed the team.');
      expect(document.getElementById('monitor-thinking')).toBeNull();
      expect(btn().disabled).toBe(false);
    });

    it("keeps a send's thinking line through a redraw, until the send ends", async () => {
      let scoutDone;
      globalThis.ShipLog = { execute: vi.fn(() => new Promise(r => { scoutDone = () => r({ content: 'Scout result', agent: 'Scout' }); })) };
      send('@Scout find leads');
      const line = document.getElementById('monitor-thinking');
      redraw();
      expect(document.getElementById('monitor-thinking')).toBe(line);
      scoutDone();
      await tick();
      expect(document.getElementById('monitor-thinking')).toBeNull();
      // With no send out, a redraw brings back nothing of it.
      redraw();
      expect(document.getElementById('monitor-thinking')).toBeNull();
      expect(document.getElementById('nice-monitor-content').textContent).toContain('Scout result');
    });

    it("frees the panel when NICE's own send throws before it gets going", () => {
      globalThis.AgentExecutor = { converse: vi.fn(() => { throw new Error('No tools could load'); }) };
      const bp = { id: 'a1', name: 'Scout', config: { tools: ['gmail_send'] } };
      State.set('agents', [bp]);
      globalThis.Blueprints = { getAgent: (id) => (id === 'a1' ? bp : null) };
      send('@Scout email the team');
      expect(btn().disabled).toBe(false);
      expect(document.getElementById('monitor-thinking')).toBeNull();
      const last = PromptPanel.messages().slice(-1)[0];
      expect(last.error).toBe(true);
      expect(last.text).toContain('No tools could load');
    });
  });

  it('frees the panel when setting up the cards throws', () => {
    const requiredCapability = AttachmentUtils.requiredCapability;
    AttachmentUtils.requiredCapability = () => { throw new Error('Could not read the attachment'); };
    try {
      PromptPanel._sendToCards('Look at this', [{ kind: 'image', name: 'shop.png', dataUrl: 'data:image/png;base64,AA' }]);
    } finally { AttachmentUtils.requiredCapability = requiredCapability; }
    expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ modelId: 'gemini-2-5-flash', error: true, text: 'Could not read the attachment' });
    expect(document.getElementById('nice-ai-send').disabled).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('drops replies still on their way when another conversation opens', async () => {
    let release;
    globalThis.fetch = vi.fn(() => new Promise(r => { release = r; }));
    PromptPanel._sendToCards('Slow one');
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    PromptPanel._reload();
    expect(SpaceCards.busy()).toBe(false);
    release({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'late' }] }) });
    await new Promise(r => setTimeout(r, 0));
    expect(PromptPanel.messages().some(m => m.text === 'late')).toBe(false);
  });
});

describe('Sending from the panel on Space', () => {
  beforeEach(() => { State.set('user', { id: 'u1', email: 'pilot@test.com' }); });
  afterEach(() => { delete globalThis.Blueprints; delete globalThis.ShipLog; });

  it("answers slash commands itself on the monitor, then hides it when a prompt goes to the cards", async () => {
    send('/help');
    expect(calls).toHaveLength(0);
    expect(monitorOpen()).toBe(true);
    const help = PromptPanel.messages().slice(-2);
    expect(help[0].to).toBeUndefined();
    expect(help[1].modelId).toBeUndefined();
    send('Name my bakery');
    expect(monitorOpen()).toBe(false);
    await settled();
    expect(calls.map(c => c.model)).toEqual(['gemini-2-5-flash']);
    expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ modelId: 'gemini-2-5-flash' });
  });

  it('keeps navigation with NICE', () => {
    vi.useFakeTimers();
    try {
      send('create a mission');
      expect(monitorOpen()).toBe(true);
      // The reply lands after a short beat, then the command runs.
      vi.advanceTimersByTime(1000);
    } finally { vi.useRealTimers(); }
    expect(PromptPanel.messages().slice(-1)[0].text).toContain('Opening Missions');
    expect(calls).toHaveLength(0);
    expect(PromptPanel.messages().some(m => m.to || m.modelId)).toBe(false);
  });

  it('keeps auto-missions with NICE', async () => {
    send('write me a tagline');
    expect(monitorOpen()).toBe(true);
    await vi.waitFor(() => expect(PromptPanel.messages().slice(-1)[0].text).toContain('Mission Created'));
    expect(calls).toHaveLength(0);
    expect(PromptPanel.messages().some(m => m.to || m.modelId)).toBe(false);
  });

  describe('a reply that asks NICE to run a command', () => {
    let run;
    beforeEach(() => {
      State.set('spaceships', [{ id: 's1' }]); // review mode is the default
      run = vi.fn(async (input) => ({ ok: true, msg: `Mission created: ${input.title}` }));
      ToolRegistry.register({ id: 'create-mission', name: 'Create Mission', sideEffect: true, execute: run });
      globalThis.fetch = vi.fn(async (url, init) => {
        calls.push(JSON.parse(init.body));
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'On it. [EXEC: create_mission | Write a tagline]' }] }) };
      });
    });
    const id = 'gemini-2-5-flash';

    it('asks on the card, not behind it, and runs the command once approved', async () => {
      send('Plan my launch');
      await vi.waitFor(() => expect(SpaceCards.approval(id)).toBeTruthy());
      expect(SpaceCards.approval(id)).toMatchObject({ tool: 'Create Mission', input: { title: 'Write a tagline' } });
      expect(monitorOpen()).toBe(false);
      expect(document.querySelector('.monitor-approval')).toBeNull();
      expect(run).not.toHaveBeenCalled();
      SpaceCards.answer(id, true, SpaceCards.approval(id).token);
      await vi.waitFor(() => expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ modelId: id, note: true, text: '**Done:** Mission created: Write a tagline' }));
      expect(run).toHaveBeenCalledTimes(1);
      expect(SpaceCards.approval(id)).toBeNull();
    });

    it('records a denial on the card and runs nothing', async () => {
      send('Plan my launch');
      await vi.waitFor(() => expect(SpaceCards.approval(id)).toBeTruthy());
      SpaceCards.answer(id, false, SpaceCards.approval(id).token);
      await vi.waitFor(() => expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ modelId: id, note: true }));
      expect(PromptPanel.messages().slice(-1)[0].text).toContain('Cancelled');
      expect(run).not.toHaveBeenCalled();
    });

    it('answers only the request the buttons were drawn for (a double click runs one command)', async () => {
      globalThis.fetch = vi.fn(async (url, init) => {
        calls.push(JSON.parse(init.body));
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Two. [EXEC: create_mission | First one] [EXEC: create_mission | Second one]' }] }) };
      });
      send('Plan two things');
      await vi.waitFor(() => expect(SpaceCards.approval(id)).toBeTruthy());
      const first = SpaceCards.approval(id).token;
      expect(SpaceCards.answer(id, true, first)).toBe(true);
      await vi.waitFor(() => expect(SpaceCards.approval(id)?.input).toEqual({ title: 'Second one' }));
      // The second click of the double click still carries the first token.
      expect(SpaceCards.answer(id, true, first)).toBe(false);
      await new Promise(r => setTimeout(r, 0));
      expect(run).toHaveBeenCalledTimes(1);
      expect(SpaceCards.approval(id)).toBeTruthy();
    });

    it('runs nothing when several cards answer at once, and says so on each card', async () => {
      globalThis.fetch = vi.fn(async (url, init) => {
        calls.push(JSON.parse(init.body));
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Done, I created the mission for you. [EXEC: create_mission | Multi]' }] }) };
      });
      SpaceCards.toggle('grok-4-3');
      send('Plan my launch');
      await settled();
      await new Promise(r => setTimeout(r, 0));
      expect(run).not.toHaveBeenCalled();
      expect(SpaceCards.approval(id)).toBeNull();
      const notes = PromptPanel.messages().filter(m => m.note);
      expect(notes.map(m => m.modelId).sort()).toEqual(['gemini-2-5-flash', 'grok-4-3']);
      expect(notes[0].text).toBe('This model asked to run Create Mission. Send to this card alone to run it.');
      // Each note sits in its own card's exchange.
      const t = SpaceCards.threads(PromptPanel.messages());
      expect(t['grok-4-3'][0].replies.map(r => !!r.note)).toEqual([false, true]);
    });

    it('skips the waiting command when a new prompt goes to the card, under the reply that asked', async () => {
      let n = 0;
      globalThis.fetch = vi.fn(async (url, init) => {
        calls.push(JSON.parse(init.body));
        const text = ++n === 1 ? 'On it. [EXEC: create_mission | Pending one]' : 'Plain answer.';
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text }] }) };
      });
      send('Plan my launch');
      await vi.waitFor(() => expect(SpaceCards.approval(id)).toBeTruthy());
      send('Something else');
      await settled();
      await vi.waitFor(() => expect(PromptPanel.messages().some(m => m.note)).toBe(true));
      expect(SpaceCards.approval(id)).toBeNull();
      expect(run).not.toHaveBeenCalled();
      const t = SpaceCards.threads(PromptPanel.messages())[id];
      expect(t.map(ex => [ex.ask.text, ex.replies.map(r => r.text)])).toEqual([
        ['Plan my launch', ['On it. [EXEC: create_mission | Pending one]', '**Skipped:** Create Mission did not run because you sent this card a new prompt first.']],
        ['Something else', ['Plain answer.']],
      ]);
      expect(PromptPanel.messages().some(m => /declined/.test(m.text || ''))).toBe(false);
    });

    for (const newAsksToo of [false, true]) {
      it(`stops at a newer prompt even when nothing was waiting at the time (new reply ${newAsksToo ? 'asks too' : 'plain'})`, async () => {
        // The first command takes a moment to run; the new prompt goes out meanwhile.
        let finishInsert;
        run.mockImplementation((input) => new Promise(r => { finishInsert = () => r({ ok: true, msg: `Mission created: ${input.title}` }); }));
        let n = 0;
        globalThis.fetch = vi.fn(async (url, init) => {
          calls.push(JSON.parse(init.body));
          const text = ++n === 1 ? 'Two. [EXEC: create_mission | First one] [EXEC: create_mission | Second one]'
            : newAsksToo ? 'Third. [EXEC: create_mission | Third one]' : 'Plain answer.';
          return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text }] }) };
        });
        send('Plan two things');
        await vi.waitFor(() => expect(SpaceCards.approval(id)).toBeTruthy());
        SpaceCards.answer(id, true, SpaceCards.approval(id).token);
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
        expect(SpaceCards.approval(id)).toBeNull();
        send('Next question');
        await settled();
        finishInsert();
        await vi.waitFor(() => expect(PromptPanel.messages().filter(m => m.note)).toHaveLength(2));
        const t = SpaceCards.threads(PromptPanel.messages())[id];
        expect(t[0].replies.slice(1).map(r => r.text)).toEqual([
          '**Done:** Mission created: First one',
          '**Skipped:** Create Mission did not run because you sent this card a new prompt first.',
        ]);
        expect(t[1].replies.map(r => r.text)).toEqual([newAsksToo ? 'Third. [EXEC: create_mission | Third one]' : 'Plain answer.']);
        // Only the new reply's own command may be waiting, under its own exchange.
        expect(SpaceCards.approval(id)?.input || null).toEqual(newAsksToo ? { title: 'Third one' } : null);
        expect(PromptPanel.messages().some(m => /declined/.test(m.text || ''))).toBe(false);
        expect(run).toHaveBeenCalledTimes(1);
      });
    }

    it('ignores markers that name no real command', async () => {
      globalThis.fetch = vi.fn(async (url, init) => {
        calls.push(JSON.parse(init.body));
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Hm. [EXEC: constructor] [EXEC: __proto__ | x] [EXEC: toString]' }] }) };
      });
      send('Plan my launch');
      await settled();
      await new Promise(r => setTimeout(r, 0));
      expect(SpaceCards.approval(id)).toBeNull();
      expect(PromptPanel.messages().some(m => m.note)).toBe(false);
      // Several cards at once: still no note naming them.
      SpaceCards.toggle('grok-4-3');
      send('Again');
      await settled();
      await new Promise(r => setTimeout(r, 0));
      expect(PromptPanel.messages().some(m => m.note)).toBe(false);
      expect(run).not.toHaveBeenCalled();
    });

    it('drops the question when the chat is cleared', async () => {
      send('Plan my launch');
      await vi.waitFor(() => expect(SpaceCards.approval(id)).toBeTruthy());
      send('/clear');
      expect(SpaceCards.approval(id)).toBeNull();
      await new Promise(r => setTimeout(r, 0));
      expect(run).not.toHaveBeenCalled();
      expect(PromptPanel.messages()).toEqual([]);
    });

    it('drops the question when another conversation opens', async () => {
      send('Plan my launch');
      await vi.waitFor(() => expect(SpaceCards.approval(id)).toBeTruthy());
      PromptPanel._reload();
      expect(SpaceCards.approval(id)).toBeNull();
      await new Promise(r => setTimeout(r, 0));
      expect(run).not.toHaveBeenCalled();
      expect(PromptPanel.messages().some(m => m.note)).toBe(false);
    });
  });

  it('keeps the prompt and says how to turn a model on when none is on', () => {
    State.set('enabled_models', {});
    PromptPanel._renderTargets();
    expect(document.getElementById('nice-ai-targets').hidden).toBe(true);
    send('Name my bakery');
    expect(calls).toHaveLength(0);
    expect(document.getElementById('nice-ai-input').value).toBe('Name my bakery');
    expect(Notify.send).toHaveBeenCalledWith(expect.objectContaining({ title: 'No model is on' }));
    expect(PromptPanel.messages()).toEqual([]);
  });

  it('sends an @mention to the agent, not the cards', async () => {
    localStorage.setItem(Utils.KEYS.mcShip, 's1');
    State.set('spaceships', [{ id: 's1', slot_assignments: { 0: 'a1' } }]);
    State.set('agents', [{ id: 'a1', name: 'Scout', config: { role: 'Research' } }]);
    globalThis.Blueprints = { getAgent: (id) => (id === 'a1' ? { id: 'a1', name: 'Scout', config: {} } : null) };
    globalThis.ShipLog = { execute: vi.fn(async () => ({ content: 'Found 3 leads', agent: 'Scout' })) };
    send('@Scout find leads');
    expect(monitorOpen()).toBe(true);
    await vi.waitFor(() => expect(PromptPanel.messages().slice(-1)[0].text).toBe('Found 3 leads'));
    expect(ShipLog.execute).toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(SpaceCards.offCard(PromptPanel.messages())).toHaveLength(1);
  });

  it('frees the cards when the server error merely mentions an abort', async () => {
    globalThis.fetch = vi.fn(async (url, init) => {
      calls.push(JSON.parse(init.body));
      return calls.length === 1
        ? { ok: false, status: 502, text: async () => JSON.stringify({ error: 'Upstream request aborted after 60s' }) }
        : { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ content: [{ type: 'text', text: 'Four.' }] }) };
    });
    send('what is two plus two');
    await settled();
    expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ modelId: 'gemini-2-5-flash', error: true, text: 'Upstream request aborted after 60s' });
    expect(document.getElementById('nice-ai-send').disabled).toBe(false);
    send('try again');
    await settled();
    expect(calls).toHaveLength(2);
    expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ modelId: 'gemini-2-5-flash', text: 'Four.' });
  });
});

describe('The model-call activity line', () => {
  beforeEach(() => LLMActivity._reset());

  it('never opens when the request fails to build', async () => {
    const sanitize = Utils.sanitizeCallsign;
    Utils.sanitizeCallsign = () => { throw new Error('Bad callsign'); };
    try {
      PromptPanel._sendToCards('Name my bakery');
      await settled();
    } finally { Utils.sanitizeCallsign = sanitize; }
    expect(PromptPanel.messages().slice(-1)[0]).toMatchObject({ error: true, text: 'Bad callsign' });
    expect(LLMActivity.isActive()).toBe(false);
  });

  it('closes when a new chat aborts the call', async () => {
    globalThis.fetch = vi.fn((url, init) => new Promise((res, rej) => {
      init.signal.addEventListener('abort', () => { const e = new Error('The operation was aborted'); e.name = 'AbortError'; rej(e); });
    }));
    PromptPanel._sendToCards('Name my bakery');
    await vi.waitFor(() => expect(LLMActivity.isActive()).toBe(true));
    PromptPanel._reload();
    await vi.waitFor(() => expect(LLMActivity.isActive()).toBe(false));
  });
});

describe('The "To …" label', () => {
  it('names the one model, counts several, and replaces the dropdown on Space', () => {
    PromptPanel._renderTargets();
    const label = document.getElementById('nice-ai-targets');
    expect(label.hidden).toBe(false);
    expect(label.textContent).toBe('To Gemini 3.5 Flash-Lite');
    expect(document.getElementById('nice-ai-model').hidden).toBe(true);
    SpaceCards.toggle('grok-4-3');
    PromptPanel._renderTargets();
    expect(label.textContent).toBe('To 2 models');
    expect(label.title).toBe('Gemini 3.5 Flash-Lite, Grok 4.7');
  });

  it('says "To the team" on a project team page, where the model menu picks nothing', () => {
    State.set('spaceships', [{ id: 'ship-77', name: 'Sunrise Bakery' }]);
    localStorage.setItem(Utils.KEYS.mcShip, 'ship-77');
    history.replaceState(null, '', '#/crew?ship=ship-77');
    try {
      PromptPanel.syncRoute();
      const label = document.getElementById('nice-ai-targets');
      expect(label.hidden).toBe(false);
      expect(label.textContent).toBe('To the team');
      expect(document.getElementById('nice-ai-model').hidden).toBe(true);
      expect(document.getElementById('nice-ai-input').placeholder).toBe('Message the Sunrise Bakery team…');
    } finally {
      State.set('spaceships', []);
      localStorage.removeItem(Utils.KEYS.mcShip);
      history.replaceState(null, '', '#/space');
      PromptPanel.syncRoute();
    }
  });

  it('gives the dropdown back outside Space, and the Compare toggle is gone', () => {
    history.replaceState(null, '', '#/crew');
    PromptPanel._renderTargets();
    expect(document.getElementById('nice-ai-targets').hidden).toBe(true);
    expect(document.getElementById('nice-ai-model').hidden).toBe(false);
    expect(document.getElementById('nice-ai-compare')).toBeNull();
  });
});

describe('A new chat redraws Space', () => {
  afterEach(() => { delete globalThis.ChatView; delete Router.drawn; });

  it('only when the router has Space drawn', () => {
    globalThis.ChatView = { render: vi.fn() };
    Router.drawn = () => ChatView;
    PromptPanel._reload();
    expect(ChatView.render).toHaveBeenCalledTimes(1);
    expect(ChatView.render).toHaveBeenCalledWith(document.getElementById('app-view'));
    // Another view drawn, or a swap still on its way to Space: the router
    // draws Space itself, from the chat just loaded.
    Router.drawn = () => ({ title: 'Ship' });
    PromptPanel._reload();
    Router.drawn = () => null;
    PromptPanel._reload();
    expect(ChatView.render).toHaveBeenCalledTimes(1);
  });
});

describe('Opening a stored conversation from the sidebar', () => {
  const store = (msgs) => localStorage.setItem(Utils.KEYS.aiMessages, JSON.stringify(msgs));

  it("shows NICE's own replies on the monitor, over the cards", () => {
    store([
      { role: 'user', text: 'Name it', to: ['gemini-2-5-flash'], v: 2 },
      { role: 'assistant', text: 'Rise & Co.', modelId: 'gemini-2-5-flash', agent: 'NICE', v: 2 },
      { role: 'user', text: '@Scout find leads', v: 2 },
      { role: 'assistant', text: 'Found 3 leads', agent: 'Scout', v: 2 },
    ]);
    PromptPanel._showConversation();
    expect(monitorOpen()).toBe(true);
    expect(document.getElementById('nice-monitor-content').textContent).toContain('Found 3 leads');
  });

  it('opens straight onto the cards when every reply sits on one', () => {
    store([
      { role: 'user', text: 'Name it', to: ['gemini-2-5-flash'], v: 2 },
      { role: 'assistant', text: 'Rise & Co.', modelId: 'gemini-2-5-flash', agent: 'NICE', v: 2 },
    ]);
    PromptPanel._showConversation();
    expect(monitorOpen()).toBe(false);
    expect(SpaceCards.threads(PromptPanel.messages())['gemini-2-5-flash']).toHaveLength(1);
  });

  it('lands on Space from another page and keeps the monitor up', async () => {
    // The full panel this time: its hashchange handler closes the monitor on
    // navigation, except for the hop this open makes.
    PromptPanel.destroy();
    PromptPanel.init();
    history.replaceState(null, '', '#/crew');
    store([{ role: 'user', text: '/help', v: 2 }, { role: 'assistant', text: 'Slash commands', agent: null, v: 2 }]);
    PromptPanel._showConversation();
    expect(location.hash).toBe('#/space');
    await new Promise(r => setTimeout(r, 0));
    expect(monitorOpen()).toBe(true);
  });
});

describe('Conversations from before cards', () => {
  it('load with each reply on the card of the model that answered', () => {
    localStorage.setItem(Utils.KEYS.aiMessages, JSON.stringify([
      { role: 'user', text: 'Hi', ts: 1 },
      { role: 'assistant', text: 'Hello', agent: 'NICE', model: 'NICE Auto → Grok 4.3', ts: 2 },
      { role: 'user', text: 'Plain question', ts: 3 },
      { role: 'assistant', text: 'Plain answer', agent: 'NICE', model: 'Gemini 2.5 Flash', ts: 4 },
    ]));
    PromptPanel._reload();
    const t = SpaceCards.threads(PromptPanel.messages());
    expect(t['grok-4-3'].map(ex => ex.replies[0].text)).toEqual(['Hello']);
    expect(t['gemini-2-5-flash'].map(ex => ex.replies[0].text)).toEqual(['Plain answer']);
  });

  it('continue with the old thread as the card history', async () => {
    localStorage.setItem(Utils.KEYS.aiMessages, JSON.stringify([
      { role: 'user', text: 'Old question', ts: 1 },
      { role: 'assistant', text: 'Old answer', agent: 'NICE', model: 'Gemini 2.5 Flash', ts: 2 },
    ]));
    PromptPanel._reload();
    PromptPanel._sendToCards('New question');
    await settled();
    expect(calls[0].messages.map(m => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(calls[0].messages[1].content).toBe('Old answer');
  });
});

describe('PromptPanel._compareCardHTML (comparisons saved before cards)', () => {
  const base = { role: 'assistant', type: 'compare', ts: Date.now(), picked: null };

  it('shows a writing state, answers with a keep button, and errors', () => {
    const html = PromptPanel._compareCardHTML({ ...base, answers: [
      { model: 'gemini-2-5-flash', label: 'Gemini 2.5 Flash', pool: 'Free', text: '', pending: true },
      { model: 'grok-4-3', label: 'Grok 4.3', pool: 'Standard', text: 'Lemon buns.', pending: false },
      { model: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash', pool: 'Standard', text: '', pending: false, error: 'Out of <b>tokens</b>' },
    ] }, 4);
    const el = document.createElement('div');
    el.innerHTML = html;
    const cards = el.querySelectorAll('.monitor-compare-card');
    expect(cards[0].textContent).toContain('Writing');
    expect(cards[1].querySelector('.monitor-compare-pick').dataset).toMatchObject({ msg: '4', answer: '1' });
    expect(cards[2].querySelector('.monitor-compare-error').textContent).toBe('Out of <b>tokens</b>');
    expect(cards[2].querySelector('b')).toBeNull();
  });

  it('marks the kept answer and dims the rest', () => {
    const html = PromptPanel._compareCardHTML({ ...base, picked: 0, answers: [
      { label: 'Gemini 2.5 Flash', pool: 'Free', text: 'A', pending: false },
      { label: 'Grok 4.3', pool: 'Standard', text: 'B', pending: false },
    ] }, 0);
    const el = document.createElement('div');
    el.innerHTML = html;
    const cards = el.querySelectorAll('.monitor-compare-card');
    expect(cards[0].classList.contains('picked')).toBe(true);
    expect(cards[0].textContent).toContain('Kept');
    expect(cards[1].classList.contains('dim')).toBe(true);
    expect(el.querySelector('.monitor-compare-pick')).toBeNull();
  });

  it('treats an answer left pending by a reload as interrupted', () => {
    const html = PromptPanel._compareCardHTML({ ...base, ts: Date.now() - 10 * 60 * 1000, answers: [
      { label: 'Grok 4.3', pool: 'Standard', text: '', pending: true },
    ] }, 0);
    expect(html).toContain('Interrupted before it finished.');
  });
});

describe('The monitor and odd stored messages', () => {
  it('opens on a stored comparison that has no text of its own', () => {
    localStorage.setItem(Utils.KEYS.aiMessages, JSON.stringify([
      { role: 'user', text: 'q', ts: 1 },
      { role: 'assistant', type: 'compare', answers: [{ model: 'grok-4-3', label: 'Grok 4.3', text: 'B' }], ts: 4 },
    ]));
    PromptPanel._reload();
    expect(() => PromptPanel.toggle()).not.toThrow();
    expect(monitorOpen()).toBe(true);
  });
});

describe('PromptPanel._md lists', () => {
  it('puts no line breaks between list items or under the list', () => {
    const html = PromptPanel._md('Ideas:\n\n- Morning ritual\n- Neighborhood\n\n1. One\n2. Two\n\nWant more?');
    expect(html).toContain('<ul><li>Morning ritual</li><li>Neighborhood</li></ul>');
    expect(html).toContain('<ol><li class="monitor-ol-item">One</li><li class="monitor-ol-item">Two</li></ol>');
    expect(html).not.toMatch(/<\/(ul|ol)><br>/);
    expect(html).toContain('Want more?');
  });

  it('keeps line breaks in ordinary text', () => {
    expect(PromptPanel._md('Line one\nLine two')).toBe('<p>Line one<br>Line two</p>');
  });
});

describe('PromptPanel._contentText', () => {
  it('joins the text parts of nice-ai content', () => {
    expect(PromptPanel._contentText([{ type: 'text', text: 'Hello ' }, { type: 'image', url: 'x' }, { type: 'text', text: 'there' }])).toBe('Hello there');
  });
  it('passes strings through and turns anything else into empty text', () => {
    expect(PromptPanel._contentText('plain')).toBe('plain');
    expect(PromptPanel._contentText(null)).toBe('');
    expect(PromptPanel._contentText({ text: 'x' })).toBe('');
  });
});

describe('Models on the user\'s own keys', () => {
  const OWN = 'byo:openai:gpt-5';
  function desktop(chat) {
    window.NiceDesktop = { llm: {
      providers: async () => [{ id: 'openai', label: 'OpenAI', hasKey: true }],
      models: async () => [{ id: 'gpt-5', label: 'GPT-5' }],
      chat: chat || vi.fn(async () => ({ content: [{ type: 'text', text: 'Answer from your key' }], usage: { input_tokens: 3, output_tokens: 2 } })),
    } };
  }
  afterEach(() => { delete window.NiceDesktop; OwnKeys._test.reset(); localStorage.removeItem(Utils.KEYS.ownModels); });

  it('gets a card once switched on, labelled as the user\'s key', async () => {
    desktop();
    await OwnKeys.load(true);
    expect(SpaceCards.available()).not.toContain(OWN);
    OwnKeys.setOn(OWN, true);
    expect(SpaceCards.available().at(-1)).toBe(OWN);
    expect(SpaceCards.label(OWN)).toBe('GPT-5');
    expect(SpaceCards.provider(OWN)).toBe('OpenAI (your key)');
    expect(SpaceCards.poolLabel(OWN)).toBe('');
    expect(SpaceCards.planAllows(OWN)).toBe(true);
  });

  it('answers through the desktop app with the theme\'s prompt from nice-ai, never a nice-ai model call', async () => {
    const chat = vi.fn(async () => ({ content: [{ type: 'text', text: 'Answer from your key' }] }));
    desktop(chat);
    await OwnKeys.load(true);
    OwnKeys.setOn(OWN, true);
    SpaceCards.toggle(OWN);
    SpaceCards.toggle('gemini-2-5-flash');
    PromptPanel._sendToCards('Name my bakery');
    await settled();
    expect(calls.filter(c => !c.prompt_only).map(c => c.model)).toEqual([]);
    const promptReq = calls.find(c => c.prompt_only);
    expect(promptReq).toMatchObject({ provider: 'openai', theme_id: expect.any(String) });
    expect(promptReq.messages).toBeUndefined();
    const body = chat.mock.calls[0][0];
    expect(body.model).toBe(OWN);
    expect(body.messages[0]).toEqual({ role: 'system', content: 'THEME PROMPT for openai' });
    expect(body.messages.at(-1).role).toBe('user');
    const reply = PromptPanel.messages().find(m => m.role === 'assistant');
    expect(reply).toMatchObject({ modelId: OWN, text: 'Answer from your key', model: 'GPT-5' });
  });

  it('asks nice-ai for the prompt once while nothing about it changes', async () => {
    desktop();
    await OwnKeys.load(true);
    OwnKeys.setOn(OWN, true);
    SpaceCards.toggle(OWN);
    SpaceCards.toggle('gemini-2-5-flash');
    PromptPanel._sendToCards('One');
    await settled();
    PromptPanel._sendToCards('Two');
    await settled();
    expect(calls.filter(c => c.prompt_only)).toHaveLength(1);
  });

  it('joins the chat model menu, picks as itself, and can read images only', async () => {
    desktop();
    globalThis.LLM_MODELS = [{ id: 'gemini-2-5-flash', label: 'Gemini 2.5 Flash', provider: 'google' }];
    globalThis.LLM_PROVIDERS = [{ id: 'google', name: 'Google' }];
    await OwnKeys.load(true);
    OwnKeys.setOn(OWN, true);
    PromptPanel._populateModelDropdown();
    const select = document.getElementById('nice-ai-model');
    const group = [...select.querySelectorAll('optgroup')].find(g => g.label === 'OpenAI (your key)');
    expect([...group.querySelectorAll('option')].map(o => [o.value, o.textContent])).toEqual([[OWN, 'GPT-5']]);
    select.value = OWN;
    expect(PromptPanel._getSelectedModel()).toEqual({ id: OWN, label: 'GPT-5' });
    expect(PromptPanel._modelHasCapability(OWN, 'vision')).toBe(true);
    expect(PromptPanel._modelHasCapability(OWN, 'pdf')).toBe(false);
  });

  async function ownCard(chat) {
    desktop(chat);
    await OwnKeys.load(true);
    OwnKeys.setOn(OWN, true);
    SpaceCards.toggle(OWN);
    SpaceCards.toggle('gemini-2-5-flash');
  }

  it('asks nice-ai again when the theme changes', async () => {
    await ownCard();
    localStorage.setItem(Utils.KEYS.theme, 'nice');
    PromptPanel._sendToCards('One');
    await settled();
    localStorage.setItem(Utils.KEYS.theme, 'matrix');
    PromptPanel._sendToCards('Two');
    await settled();
    expect(calls.filter(c => c.prompt_only).map(c => c.theme_id)).toEqual(['nice', 'matrix']);
  });

  it('says to sign in, on the card, when there is no NICE session', async () => {
    await ownCard();
    const getSession = SB.client.auth.getSession;
    SB.client.auth.getSession = async () => ({ data: { session: null } });
    try {
      PromptPanel._sendToCards('Hi');
      await settled();
    } finally { SB.client.auth.getSession = getSession; }
    const reply = PromptPanel.messages().find(m => m.role === 'assistant');
    expect(reply).toMatchObject({ modelId: OWN, error: true });
    expect(reply.text).toMatch(/^Sign in to La Forge to use your own keys here/);
    expect(window.NiceDesktop.llm.chat).not.toHaveBeenCalled();
  });

  it('drops a reply that comes back after the card was stopped', async () => {
    let answer;
    await ownCard(vi.fn(() => new Promise(r => { answer = r; })));
    PromptPanel._sendToCards('Slow one');
    await vi.waitFor(() => { if (!answer) throw new Error('not called yet'); });
    PromptPanel.destroy();
    answer({ content: [{ type: 'text', text: 'Too late' }] });
    await new Promise(r => setTimeout(r, 20));
    expect(PromptPanel.messages().some(m => m.text === 'Too late')).toBe(false);
  });

  it('says on the card when the provider turns the call down', async () => {
    desktop(vi.fn(async () => { throw { code: 'EKEY', message: 'OpenAI refused the key.' }; }));
    await OwnKeys.load(true);
    OwnKeys.setOn(OWN, true);
    SpaceCards.toggle(OWN);
    SpaceCards.toggle('gemini-2-5-flash');
    PromptPanel._sendToCards('Hi');
    await settled();
    const reply = PromptPanel.messages().find(m => m.role === 'assistant');
    expect(reply.modelId).toBe(OWN);
    expect(reply.error).toBe(true);
    expect(reply.text).toBe('OpenAI refused the key.');
  });
});

describe('Markdown links', () => {
  it('links [text](https://…) once, and leaves other schemes as text', () => {
    const html = PromptPanel._md('See [Node <b>releases</b>](https://nodejs.org/en/a?x=1&y="2") and [bad](javascript:alert(1)).');
    const box = document.createElement('div');
    box.innerHTML = html;
    const links = [...box.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://nodejs.org/en/a?x=1&y="2"');
    expect(links[0].textContent).toBe('Node <b>releases</b>');
    expect(box.querySelector('b')).toBeNull();
    expect(box.textContent).toContain('[bad](javascript:alert(1))');
  });
});
