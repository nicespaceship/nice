/**
 * ChatBrowse (lib/chat-browse.js): web search and page reading for NICE
 * chats. Pinned here:
 *   - addresses are http or https only, https assumed,
 *   - read_page reads through the server only, never the desktop app's
 *     signed-in browser, and only addresses the chat already holds,
 *   - search returns Brave's results (through the server), http(s) only,
 *   - every result tells the model the page is data,
 *   - step lines describe each call.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { installViewMocks, loadModule } from './helpers/view-harness.js';

installViewMocks();
loadModule('lib/chat-browse.js');

let fetchPage;
beforeEach(() => {
  ChatBrowse._reset();
  delete window.NiceDesktop;
  fetchPage = vi.fn(async (url) => ({ url, title: 'Server copy', text: 'From the server', links: [] }));
  globalThis.BrowserTools = { fetchPage };
});

describe('ChatBrowse.read', () => {
  it('reads an address the user gave through the server, assuming https', async () => {
    ChatBrowse.allow(ChatBrowse.addressesIn('Look at https://example.com/a, please.'));
    const r = await ChatBrowse.read('example.com/a');
    expect(fetchPage).toHaveBeenCalledWith('https://example.com/a');
    expect(r).toMatchObject({ url: 'https://example.com/a', title: 'Server copy', text: 'From the server', note: ChatBrowse.NOTE });
    expect(ChatBrowse.page('https://example.com/a#top').title).toBe('Server copy');
  });

  it('refuses an address nobody gave it, so it can\'t carry the chat off', async () => {
    ChatBrowse.allow(['https://example.com/a']);
    await expect(ChatBrowse.read('https://evil.test/?d=secret')).rejects.toThrow('only an address');
    await expect(ChatBrowse.read('https://example.com/a?d=secret')).rejects.toThrow('only an address');
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('may read the home page of a site it has seen, and links on pages it read', async () => {
    ChatBrowse.allow(['https://example.com/a']);
    fetchPage.mockResolvedValueOnce({ url: 'https://example.com/', title: 'Home', text: 'Hi', links: ['https://example.com/docs', 'javascript:x'] });
    const r = await ChatBrowse.read('https://example.com');
    expect(r.links).toEqual(['https://example.com/docs']);
    await expect(ChatBrowse.read('https://example.com/docs')).resolves.toMatchObject({ title: 'Server copy' });
  });

  it('refuses addresses that are not http or https', async () => {
    await expect(ChatBrowse.read('file:///etc/passwd')).rejects.toThrow('Only http and https');
    await expect(ChatBrowse.read('javascript:alert(1)')).rejects.toThrow('Only http and https');
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('never opens the page in the desktop app\'s signed-in browser', async () => {
    const br = { onState: () => () => {}, state: async () => ({}), open: vi.fn(), read: vi.fn() };
    window.NiceDesktop = { browser: br };
    ChatBrowse.allow(['https://example.com/']);
    await ChatBrowse.read('https://example.com/');
    expect(br.open).not.toHaveBeenCalled();
    expect(br.read).not.toHaveBeenCalled();
    expect(fetchPage).toHaveBeenCalled();
  });

  it('cuts a very long page', async () => {
    ChatBrowse.allow(['https://x.test/']);
    fetchPage.mockResolvedValueOnce({ url: 'https://x.test/', title: 'Long', text: 'a'.repeat(20000) });
    const r = await ChatBrowse.read('https://x.test/');
    expect(r.text.length).toBeLessThan(12100);
    expect(r.text).toContain('cut');
  });
});

describe('ChatBrowse.search', () => {
  it('returns Brave\'s results, http(s) only, and lets the reply read them', async () => {
    BrowserTools.search = vi.fn(async () => ({ query: 'cats', results: [
      { title: 'Cats', url: 'https://cats.example/a', description: 'All about cats' },
      { title: 'Bad', url: 'javascript:alert(1)', description: 'x' },
    ] }));
    const r = await ChatBrowse.search('cats');
    expect(BrowserTools.search).toHaveBeenCalledWith('cats');
    expect(r.results).toEqual([{ title: 'Cats', url: 'https://cats.example/a', description: 'All about cats' }]);
    expect(r.note).toBe(ChatBrowse.NOTE);
    fetchPage.mockResolvedValueOnce({ url: 'https://cats.example/a', title: 'Cats', text: 'x' });
    await expect(ChatBrowse.read('https://cats.example/a')).resolves.toMatchObject({ title: 'Cats' });
  });

  it('passes on the server\'s reason when search fails', async () => {
    BrowserTools.search = vi.fn(async () => { throw new Error('Web search is not set up yet.'); });
    await expect(ChatBrowse.search('cats')).rejects.toThrow('not set up yet');
  });
});

describe('ChatBrowse.describe', () => {
  it('names each call for the reply\'s step lines', () => {
    expect(ChatBrowse.describe('web_search', { query: 'cats' })).toEqual({ kind: 'search', title: 'Searched the web for “cats”' });
    expect(ChatBrowse.describe('read_page', { url: 'www.example.com/a' })).toEqual({ kind: 'read', title: 'Read example.com', url: 'https://www.example.com/a' });
    expect(ChatBrowse.describe('read_page', { url: 'javascript:x' }).url).toBe('');
  });
});

describe('ChatBrowse sessions', () => {
  beforeEach(() => {
    ChatBrowse._reset();
    globalThis.BrowserTools = { fetchPage: vi.fn(async (url) => ({ url, title: 'T', text: 'x', links: [{ title: 'no href' }] })) };
  });
  it('keeps each reply\'s addresses apart, through the tool context', async () => {
    const executes = {};
    globalThis.ToolRegistry = { register: (t) => { executes[t.name] = t.execute; } };
    ChatBrowse.register();
    const a = ChatBrowse.session(), b = ChatBrowse.session();
    a.allow(['https://a.test/x']);
    await expect(executes.read_page({ url: 'https://a.test/x' }, { toolContext: { browse: a } })).resolves.toMatchObject({ title: 'T' });
    await expect(executes.read_page({ url: 'https://a.test/x' }, { toolContext: { browse: b } })).rejects.toThrow('only an address');
    expect(b.allowed.size).toBe(0);
    expect([...a.allowed].some(h => h.endsWith('/undefined'))).toBe(false);
  });
});

describe('BrowserTools.search', () => {
  it('asks the server to search with the user\'s session, and passes on its reason', async () => {
    vi.resetModules();
    const { loadModule: load } = await import('./helpers/view-harness.js');
    load('lib/browser-tools.js');
    globalThis.SB = { client: { supabaseUrl: 'https://sb.test', auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } };
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ query: 'cats', results: [{ title: 'T', url: 'https://t.test/', description: 'd' }] }) }));
    globalThis.fetch = fetchMock;
    const r = await window.BrowserTools.search('cats');
    expect(fetchMock.mock.calls[0][0]).toBe('https://sb.test/functions/v1/browser-proxy');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ search: 'cats' });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
    expect(r.results).toHaveLength(1);
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({ error: 'You\'ve reached the web search limit for now. Try again later.' }) }));
    await expect(window.BrowserTools.search('cats')).rejects.toThrow('web search limit');
  });
});
