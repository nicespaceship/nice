/**
 * ChatStore (lib/chat-store.js): the NICE chat app's projects, chats and
 * messages. Pinned here:
 *   - each account on the device has its own record (and guests theirs),
 *   - chats sit in a project or loose, newest first; a project goes with its chats,
 *   - a chat takes its first prompt as its title, names are trimmed and capped,
 *   - a reply left pending by a closed page reads as stopped on the next load,
 *   - a broken record starts empty instead of throwing,
 *   - every change fires the event.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { installViewMocks, loadModule } from './helpers/view-harness.js';

installViewMocks();
loadModule('lib/chat-store.js');

beforeEach(() => {
  localStorage.clear();
  State.set('user', { id: 'u1' });
  ChatStore._reset();
});

describe('ChatStore', () => {
  it('keeps each account in its own record', () => {
    ChatStore.createProject('Mine');
    expect(JSON.parse(localStorage.getItem('nice-chats-u1')).projects).toHaveLength(1);
    State.set('user', { id: 'u2' });
    expect(ChatStore.projects()).toEqual([]);
    State.set('user', null);
    expect(ChatStore.projects()).toEqual([]);
    ChatStore.createChat();
    expect(JSON.parse(localStorage.getItem('nice-chats-guest')).chats).toHaveLength(1);
    State.set('user', { id: 'u1' });
    expect(ChatStore.projects().map(p => p.name)).toEqual(['Mine']);
  });

  it('lists a project’s chats apart from the loose ones, newest first', () => {
    const p = ChatStore.createProject('Launch');
    const a = ChatStore.createChat({ projectId: p.id });
    const b = ChatStore.createChat();
    const c = ChatStore.createChat({ projectId: p.id });
    ChatStore.addMessage(a.id, { role: 'user', text: 'later' });
    expect(ChatStore.chats(p.id).map(x => x.id)).toEqual([a.id, c.id]);
    expect(ChatStore.chats(null).map(x => x.id)).toEqual([b.id]);
    expect(ChatStore.chats()).toHaveLength(3);
  });

  it('puts a chat for a project that is gone with the loose chats', () => {
    const c = ChatStore.createChat({ projectId: 'nope' });
    expect(c.project_id).toBeNull();
  });

  it('deletes a project with its chats and their messages', () => {
    const p = ChatStore.createProject('Launch');
    const a = ChatStore.createChat({ projectId: p.id });
    const b = ChatStore.createChat();
    ChatStore.addMessage(a.id, { role: 'user', text: 'hi' });
    expect(ChatStore.deleteProject(p.id)).toBe(true);
    expect(ChatStore.project(p.id)).toBeNull();
    expect(ChatStore.chat(a.id)).toBeNull();
    expect(ChatStore.messages(a.id)).toEqual([]);
    expect(ChatStore.chat(b.id)).toBeTruthy();
    expect(ChatStore.deleteProject(p.id)).toBe(false);
  });

  it('titles a chat from its first prompt, trimmed and capped', () => {
    const c = ChatStore.createChat();
    ChatStore.addMessage(c.id, { role: 'user', text: '  Plan   the\nlaunch  ' + 'x'.repeat(100) });
    ChatStore.addMessage(c.id, { role: 'user', text: 'second' });
    const title = ChatStore.chat(c.id).title;
    expect(title.startsWith('Plan the launch')).toBe(true);
    expect(title).toHaveLength(ChatStore.TITLE_MAX);
  });

  it('renames only to a real name', () => {
    const p = ChatStore.createProject('');
    expect(p.name).toBe('New project');
    ChatStore.renameProject(p.id, '   ');
    expect(ChatStore.project(p.id).name).toBe('New project');
    ChatStore.renameProject(p.id, ' Q1 "launch" ');
    expect(ChatStore.project(p.id).name).toBe('Q1 "launch"');
    const c = ChatStore.createChat();
    ChatStore.renameChat(c.id, 'Budget');
    expect(ChatStore.chat(c.id).title).toBe('Budget');
  });

  it('updates a reply in place and removes one', () => {
    const c = ChatStore.createChat();
    const m = ChatStore.addMessage(c.id, { role: 'assistant', text: '', model: 'gemini-2-5-flash', status: 'pending' });
    ChatStore.updateMessage(c.id, m.id, { text: 'Done', status: null });
    expect(ChatStore.messages(c.id)[0]).toMatchObject({ text: 'Done', model: 'gemini-2-5-flash' });
    expect(ChatStore.messages(c.id)[0].status).toBeUndefined();
    expect(ChatStore.removeMessage(c.id, m.id)).toBe(true);
    expect(ChatStore.messages(c.id)).toEqual([]);
  });

  it('reads a reply a closed page left pending as stopped', () => {
    const c = ChatStore.createChat();
    ChatStore.addMessage(c.id, { role: 'assistant', text: '', status: 'pending' });
    ChatStore._reset();
    ChatStore.init();
    expect(ChatStore.messages(c.id)[0].status).toBe('stopped');
  });

  it('starts empty when the saved record is broken', () => {
    localStorage.setItem('nice-chats-u1', '{not json');
    expect(ChatStore.projects()).toEqual([]);
    ChatStore._reset();
    localStorage.setItem('nice-chats-u1', JSON.stringify({ v: 1, projects: 'x' }));
    expect(ChatStore.chats()).toEqual([]);
  });

  it('fires its event on every change', () => {
    const seen = vi.fn();
    document.addEventListener(ChatStore.EVENT, seen);
    const p = ChatStore.createProject('A');
    const c = ChatStore.createChat({ projectId: p.id });
    ChatStore.addMessage(c.id, { role: 'user', text: 'hi' });
    ChatStore.deleteChat(c.id);
    document.removeEventListener(ChatStore.EVENT, seen);
    expect(seen.mock.calls.map(([e]) => e.detail.type)).toEqual(['project', 'chat', 'message', 'chat']);
  });
});

describe('ChatStore web search and steps', () => {
  it('switches web search for a chat, off by default', () => {
    const c = ChatStore.createChat();
    expect(ChatStore.chat(c.id).browse).toBeUndefined();
    ChatStore.setChatBrowse(c.id, true);
    expect(ChatStore.chat(c.id).browse).toBe(true);
    ChatStore.setChatBrowse(c.id, false);
    expect(ChatStore.chat(c.id).browse).toBeUndefined();
  });

  it('keeps a reply\'s steps, dropping links that are not http or https', () => {
    const c = ChatStore.createChat();
    const m = ChatStore.addMessage(c.id, { role: 'assistant', text: '', status: 'pending' });
    ChatStore.updateMessage(c.id, m.id, { steps: [{ kind: 'read', title: 'Read a', url: 'https://a.test/' }, { kind: 'read', title: 'Read b', url: 'javascript:alert(1)' }] });
    expect(ChatStore.messages(c.id)[0].steps).toEqual([{ kind: 'read', title: 'Read a', url: 'https://a.test/' }, { kind: 'read', title: 'Read b' }]);
    ChatStore.updateMessage(c.id, m.id, { steps: [] });
    expect(ChatStore.messages(c.id)[0].steps).toBeUndefined();
  });

  it('keeps the pages a message linked, http(s) only, three at most, their text cut', () => {
    const c = ChatStore.createChat();
    const m = ChatStore.addMessage(c.id, { role: 'user', text: 'Read these' });
    ChatStore.updateMessage(c.id, m.id, { pages: [
      { url: 'https://a.test/', title: ' A ', text: 'x'.repeat(7000) },
      { url: 'https://b.test/', error: 'Timed out' },
      { url: 'javascript:alert(1)', title: 'bad', text: 'y' },
      { url: 'https://c.test/', title: 'C', text: 'c' }, { url: 'https://d.test/', title: 'D', text: 'd' },
    ] });
    const pages = ChatStore.messages(c.id)[0].pages;
    expect(pages.map(p => p.url)).toEqual(['https://a.test/', 'https://b.test/', 'https://c.test/']);
    expect(pages[0]).toMatchObject({ title: 'A' });
    expect(pages[0].text).toHaveLength(6000);
    expect(pages[1]).toEqual({ url: 'https://b.test/', error: 'Timed out' });
    ChatStore.updateMessage(c.id, m.id, { pages: [] });
    expect(ChatStore.messages(c.id)[0].pages).toBeUndefined();
  });

  it('drops the oldest kept page text once an account holds too much, keeping the address', () => {
    const c = ChatStore.createChat();
    const ids = [];
    for (let i = 0; i < 40; i++) {
      const m = ChatStore.addMessage(c.id, { role: 'user', text: 'm' + i });
      ids.push(m.id);
      ChatStore.updateMessage(c.id, m.id, { pages: [1, 2, 3].map(n => ({ url: 'https://s' + i + '-' + n + '.test/', title: 'T', text: 'x'.repeat(6000) })) });
    }
    const msgs = ChatStore.messages(c.id);
    const total = msgs.reduce((n, m) => n + (m.pages || []).reduce((k, p) => k + (p.text || '').length, 0), 0);
    expect(total).toBeLessThanOrEqual(600000);
    expect(msgs[0].pages[0].text).toBeUndefined();
    expect(msgs[0].pages[0].url).toBe('https://s0-1.test/');
    expect(msgs.at(-1).pages[0].text).toHaveLength(6000);
  });

  it('keeps a reply\'s search sources (http or https only), Google\'s suggestions and why it could not search', () => {
    const c = ChatStore.createChat();
    const m = ChatStore.addMessage(c.id, { role: 'assistant', text: '', status: 'pending' });
    ChatStore.updateMessage(c.id, m.id, {
      sources: [{ url: 'https://a.test/', title: '  A  page ' }, { url: 'javascript:alert(1)', title: 'x' }, { title: 'no url' }],
      suggest: '<div>chips</div>', searchNote: 'limit',
    });
    const saved = ChatStore.messages(c.id)[0];
    expect(saved.sources).toEqual([{ url: 'https://a.test/', title: 'A page' }]);
    expect(saved.suggest).toBe('<div>chips</div>');
    expect(saved.searchNote).toBe('limit');
    ChatStore.updateMessage(c.id, m.id, { sources: [], suggest: null, searchNote: null });
    const cleared = ChatStore.messages(c.id)[0];
    expect(cleared.sources).toBeUndefined();
    expect(cleared.suggest).toBeUndefined();
    expect(cleared.searchNote).toBeUndefined();
  });
});

describe('ChatStore moving and forking a chat', () => {
  it('moves a chat into a project and out again, ignoring an unknown project', () => {
    const p = ChatStore.createProject('Launch');
    const c = ChatStore.createChat();
    expect(ChatStore.moveChat(c.id, p.id).project_id).toBe(p.id);
    expect(ChatStore.chats(p.id).map(x => x.id)).toEqual([c.id]);
    expect(ChatStore.moveChat(c.id, 'nope').project_id).toBe(null);
    expect(ChatStore.chats(null).map(x => x.id)).toContain(c.id);
    expect(ChatStore.moveChat('missing', p.id)).toBe(null);
  });

  it('forks a chat: same project, model and search, the finished messages and their pages', () => {
    const p = ChatStore.createProject('Launch');
    const c = ChatStore.createChat({ projectId: p.id, model: 'gpt-5-mini' });
    ChatStore.setChatBrowse(c.id, true);
    const u = ChatStore.addMessage(c.id, { role: 'user', text: 'Plan the launch' });
    ChatStore.updateMessage(c.id, u.id, { pages: [{ url: 'https://a.test/', title: 'A', text: 'long page text' }] });
    ChatStore.addMessage(c.id, { role: 'assistant', text: 'Here is a plan', model: 'gpt-5-mini' });
    ChatStore.addMessage(c.id, { role: 'assistant', text: '', status: 'pending' });
    const f = ChatStore.forkChat(c.id);
    expect(f.id).not.toBe(c.id);
    expect(f).toMatchObject({ project_id: p.id, model: 'gpt-5-mini', title: 'Plan the launch (fork)', browse: true });
    const msgs = ChatStore.messages(f.id);
    expect(msgs.map(m => [m.role, m.text])).toEqual([['user', 'Plan the launch'], ['assistant', 'Here is a plan']]);
    expect(msgs[0].pages).toEqual([{ url: 'https://a.test/', title: 'A', text: 'long page text' }]);
    expect(new Set([...msgs, ...ChatStore.messages(c.id)].map(m => m.id)).size).toBe(5);
    expect(ChatStore.messages(c.id)[0].pages[0].text).toBe('long page text');
    expect(ChatStore.forkChat('missing')).toBe(null);
  });
});
