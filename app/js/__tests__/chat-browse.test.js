/**
 * ChatBrowse (lib/chat-browse.js): web search and page reading for NICE
 * chats. Pinned here:
 *   - addresses are http or https only, https assumed,
 *   - read_page uses the shared desktop browser when it is free, and the
 *     server's reader when Code's agent holds it or on the website,
 *   - search returns DuckDuckGo's real targets, not its redirects,
 *   - every result tells the model the page is data,
 *   - step lines describe each call.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { installViewMocks, loadModule } from './helpers/view-harness.js';

installViewMocks();
loadModule('lib/browser-panel.js');
loadModule('lib/chat-browse.js');

let fetchPage;
beforeEach(() => {
  ChatBrowse._reset();
  BrowserPanel._reset();
  delete window.NiceDesktop;
  fetchPage = vi.fn(async (url) => ({ url, title: 'Server copy', text: 'From the server', links: [] }));
  globalThis.BrowserTools = { fetchPage };
});

describe('ChatBrowse.read', () => {
  it('reads through the server on the website, assuming https', async () => {
    const r = await ChatBrowse.read('example.com/a');
    expect(fetchPage).toHaveBeenCalledWith('https://example.com/a');
    expect(r).toMatchObject({ url: 'https://example.com/a', title: 'Server copy', text: 'From the server', note: ChatBrowse.NOTE });
    expect(ChatBrowse.last().via).toBe('server');
  });

  it('refuses addresses that are not http or https', async () => {
    await expect(ChatBrowse.read('file:///etc/passwd')).rejects.toThrow('Only http and https');
    await expect(ChatBrowse.read('javascript:alert(1)')).rejects.toThrow('Only http and https');
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('opens the page in the shared desktop browser when it is free', async () => {
    const br = {
      onState: () => () => {},
      state: async () => ({}),
      open: vi.fn(async (url) => ({ url, title: 'Live' })),
      read: vi.fn(async () => ({ url: 'https://example.com/', title: 'Live', text: 'From the page' })),
    };
    window.NiceDesktop = { browser: br };
    const r = await ChatBrowse.read('https://example.com/');
    expect(br.open).toHaveBeenCalledWith('https://example.com/');
    expect(r.text).toBe('From the page');
    expect(fetchPage).not.toHaveBeenCalled();
    expect(BrowserPanel.holder()).toBe(null);
  });

  it('reads through the server while Code\'s agent drives the browser', async () => {
    const br = { onState: () => () => {}, state: async () => ({}), open: vi.fn(), read: vi.fn() };
    window.NiceDesktop = { browser: br };
    BrowserPanel.lease('code');
    const r = await ChatBrowse.read('https://example.com/');
    expect(br.open).not.toHaveBeenCalled();
    expect(r.title).toBe('Server copy');
    expect(BrowserPanel.holder()).toBe('code');
  });

  it('cuts a very long page', async () => {
    fetchPage.mockResolvedValueOnce({ url: 'https://x.test/', title: 'Long', text: 'a'.repeat(20000) });
    const r = await ChatBrowse.read('https://x.test/');
    expect(r.text.length).toBeLessThan(12100);
    expect(r.text).toContain('cut');
  });
});

describe('ChatBrowse.search', () => {
  it('returns the real targets of DuckDuckGo\'s result links', async () => {
    fetchPage.mockResolvedValueOnce({
      text: 'Result one about cats and dogs\nshort\nResult two about cats',
      links: [
        '//duckduckgo.com/l/?uddg=' + encodeURIComponent('https://cats.example/a') + '&rut=x',
        'https://duckduckgo.com/settings',
        'https://dogs.example/b',
        'https://dogs.example/b',
      ],
    });
    const r = await ChatBrowse.search('cats');
    expect(fetchPage.mock.calls[0][0]).toBe('https://html.duckduckgo.com/html/?q=cats');
    expect(r.links).toEqual(['https://cats.example/a', 'https://dogs.example/b']);
    expect(r.results).not.toContain('short');
    expect(r.note).toBe(ChatBrowse.NOTE);
  });
});

describe('ChatBrowse.describe', () => {
  it('names each call for the reply\'s step lines', () => {
    expect(ChatBrowse.describe('web_search', { query: 'cats' })).toEqual({ kind: 'search', title: 'Searched the web for “cats”' });
    expect(ChatBrowse.describe('read_page', { url: 'www.example.com/a' })).toEqual({ kind: 'read', title: 'Read example.com', url: 'https://www.example.com/a' });
    expect(ChatBrowse.describe('read_page', { url: 'javascript:x' }).url).toBe('');
  });
});
