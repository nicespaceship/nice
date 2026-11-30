/* ═══════════════════════════════════════════════════════════════════
   NICE — ChatStore
   The NICE chat app's data: projects, the chats in them (or loose ones,
   outside any project) and each chat's messages. One record per account
   on this device (Utils.KEYS.chats(userId)), so a shared computer never
   shows one person's chats to another. Every change fires EVENT; a change
   made in another tab arrives through the storage event and fires it too.
═══════════════════════════════════════════════════════════════════ */

const ChatStore = (() => {
  const EVENT = 'nice:chats';
  const VERSION = 1;
  const TITLE_MAX = 60;
  const NAME_MAX = 80;

  let _cache = null;
  let _cacheKey = null;

  function _userId() {
    const user = typeof State !== 'undefined' ? State.get('user') : null;
    return (user && user.id) || null;
  }

  function _key() { return Utils.KEYS.chats(_userId()); }

  function _empty() { return { v: VERSION, projects: [], chats: [], messages: {} }; }

  function _read() {
    const key = _key();
    if (_cache && _cacheKey === key) return _cache;
    let data = null;
    try { data = JSON.parse(localStorage.getItem(key) || 'null'); } catch { data = null; }
    if (!data || data.v !== VERSION || !Array.isArray(data.projects) || !Array.isArray(data.chats) || typeof data.messages !== 'object' || !data.messages) {
      data = _empty();
    }
    _cache = data;
    _cacheKey = key;
    return data;
  }

  function _write(data, change) {
    try {
      localStorage.setItem(_key(), JSON.stringify(data));
    } catch (e) {
      // Storage full: the change stays in memory for this visit, and the
      // user hears that it will not survive a reload.
      if (typeof Notify !== 'undefined') {
        Notify.send({ title: 'Chats not saved', message: 'This browser is out of storage, so recent chats will be gone after a reload.', type: 'error' });
      }
    }
    _cache = data;
    _cacheKey = _key();
    _emit(change);
  }

  function _emit(change) {
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent(EVENT, { detail: change || {} }));
  }

  function _id() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  const _now = () => new Date().toISOString();
  const _clean = (s, max) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);
  const _byRecent = (a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at));

  /* ── Projects ── */
  function projects() {
    return _read().projects.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  }

  function project(id) { return _read().projects.find(p => p.id === id) || null; }

  function createProject(name) {
    const data = _read();
    const p = { id: _id(), name: _clean(name, NAME_MAX) || 'New project', created_at: _now() };
    data.projects.push(p);
    _write(data, { type: 'project', id: p.id });
    return p;
  }

  function renameProject(id, name) {
    const data = _read();
    const p = data.projects.find(x => x.id === id);
    const clean = _clean(name, NAME_MAX);
    if (!p || !clean || clean === p.name) return p || null;
    p.name = clean;
    _write(data, { type: 'project', id });
    return p;
  }

  // A project goes with its chats and their messages.
  function deleteProject(id) {
    const data = _read();
    if (!data.projects.some(p => p.id === id)) return false;
    data.projects = data.projects.filter(p => p.id !== id);
    data.chats.filter(c => c.project_id === id).forEach(c => { delete data.messages[c.id]; });
    data.chats = data.chats.filter(c => c.project_id !== id);
    _write(data, { type: 'project', id, deleted: true });
    return true;
  }

  /* ── Chats ── */
  // projectId null lists the loose chats; undefined lists every chat.
  function chats(projectId) {
    const all = _read().chats;
    const list = projectId === undefined ? all : all.filter(c => (c.project_id || null) === (projectId || null));
    return list.slice().sort(_byRecent);
  }

  function chat(id) { return _read().chats.find(c => c.id === id) || null; }

  function createChat({ projectId = null, model = null, title = '' } = {}) {
    const data = _read();
    const pid = projectId && data.projects.some(p => p.id === projectId) ? projectId : null;
    const now = _now();
    const c = { id: _id(), project_id: pid, title: _clean(title, TITLE_MAX), model: model || null, created_at: now, updated_at: now };
    data.chats.push(c);
    data.messages[c.id] = [];
    _write(data, { type: 'chat', id: c.id });
    return c;
  }

  function renameChat(id, title) {
    const data = _read();
    const c = data.chats.find(x => x.id === id);
    const clean = _clean(title, TITLE_MAX);
    if (!c || !clean || clean === c.title) return c || null;
    c.title = clean;
    _write(data, { type: 'chat', id });
    return c;
  }

  function setChatModel(id, model) {
    const data = _read();
    const c = data.chats.find(x => x.id === id);
    if (!c || !model || c.model === model) return c || null;
    c.model = model;
    _write(data, { type: 'chat', id });
    return c;
  }

  // Web search and page reading for this chat (ChatBrowse), off by default.
  function setChatBrowse(id, on) {
    const data = _read();
    const c = data.chats.find(x => x.id === id);
    if (!c || !!c.browse === !!on) return c || null;
    if (on) c.browse = true; else delete c.browse;
    _write(data, { type: 'chat', id });
    return c;
  }

  // Into a project, or out of any (null).
  function moveChat(id, projectId) {
    const data = _read();
    const c = data.chats.find(x => x.id === id);
    if (!c) return null;
    const pid = projectId && data.projects.some(p => p.id === projectId) ? projectId : null;
    if (c.project_id === pid) return c;
    c.project_id = pid;
    _write(data, { type: 'chat', id, moved: true });
    return c;
  }

  // A new chat with this one's conversation so far, to take another way.
  // A reply still being written stays behind. Linked pages come along with
  // their text, so the fork's model has what the thread was built on; the
  // account's page-text budget (_trimPages) still holds.
  function forkChat(id) {
    const data = _read();
    const c = data.chats.find(x => x.id === id);
    if (!c) return null;
    const now = _now();
    const title = c.title ? _clean(c.title + ' (fork)', TITLE_MAX) : '';
    const f = { id: _id(), project_id: c.project_id || null, title, model: c.model || null, created_at: now, updated_at: now, ...(c.browse ? { browse: true } : {}) };
    data.chats.push(f);
    data.messages[f.id] = (data.messages[id] || [])
      .filter(m => m.status !== 'pending')
      .map(m => {
        const copy = JSON.parse(JSON.stringify(m));
        copy.id = _id();
        // Its own time, so the page-text budget trims the fork before the
        // chat it came from.
        copy.created_at = now;
        return copy;
      });
    _trimPages(data);
    _write(data, { type: 'chat', id: f.id });
    return f;
  }

  function deleteChat(id) {
    const data = _read();
    if (!data.chats.some(c => c.id === id)) return false;
    data.chats = data.chats.filter(c => c.id !== id);
    delete data.messages[id];
    _write(data, { type: 'chat', id, deleted: true });
    return true;
  }

  /* ── Messages ── */
  function messages(chatId) { return (_read().messages[chatId] || []).slice(); }

  // A chat with no title takes its first prompt as one.
  function addMessage(chatId, msg) {
    const data = _read();
    const c = data.chats.find(x => x.id === chatId);
    if (!c) return null;
    const m = {
      id: _id(),
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      text: String(msg.text == null ? '' : msg.text),
      model: msg.model || null,
      created_at: _now(),
      ...(msg.status ? { status: msg.status } : {}),
      // Files go by name only: their contents stay with the send.
      ...(Array.isArray(msg.files) && msg.files.length
        ? { files: msg.files.map(f => ({ name: _clean(f && f.name, NAME_MAX * 2) || 'File', kind: (f && f.kind) || null })) }
        : {}),
    };
    (data.messages[chatId] = data.messages[chatId] || []).push(m);
    if (m.role === 'user' && !c.title) c.title = _clean(m.text || (m.files && m.files[0].name), TITLE_MAX);
    c.updated_at = m.created_at;
    _write(data, { type: 'message', chatId, id: m.id });
    return m;
  }

  // What a reply did on the way (searched, read a page): { kind, title, url }.
  const _steps = (list) => (Array.isArray(list) ? list : []).slice(0, 40).map(s => ({
    kind: String((s && s.kind) || 'other').slice(0, 20),
    title: _clean(s && s.title, 200),
    ...(s && typeof s.url === 'string' && /^https?:\/\//i.test(s.url) ? { url: s.url.slice(0, 2000) } : {}),
  }));

  // The pages a reply's web search cited: { url, title }, http(s) only.
  const SOURCES_MAX = 12;
  const _sources = (list) => (Array.isArray(list) ? list : [])
    .filter(c => c && typeof c.url === 'string' && /^https?:\/\//i.test(c.url))
    .slice(0, SOURCES_MAX)
    .map(c => ({ url: c.url.slice(0, 2000), title: _clean(c.title, 200) }));
  // Google's Search suggestions for a grounded reply: its own HTML, which
  // the chat shows only in a sandboxed frame.
  const SUGGEST_MAX = 20000;

  // The pages a user's message linked, as read for it: { url, title, text }
  // or { url, error }. Kept so a follow-up question still has them; text
  // is cut to what was sent with the prompt.
  // A message keeps at most PAGES_MAX pages, and an account at most
  // PAGES_TEXT_TOTAL of their text: past that the oldest pages keep their
  // address and title only, so the account's one record stays well inside
  // the browser's storage.
  const PAGES_MAX = 3;
  const PAGE_TEXT_MAX = 6000;
  const PAGES_TEXT_TOTAL = 600000;
  const _http = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
  const _pages = (list) => (Array.isArray(list) ? list : [])
    .filter(p => p && _http(p.url))
    .slice(0, PAGES_MAX)
    .map(p => ({
      url: p.url.slice(0, 2000),
      ...(_http(p.from) && p.from !== p.url ? { from: p.from.slice(0, 2000) } : {}),
      ...(p.error ? { error: _clean(p.error, 300) } : { title: _clean(p.title, 200), text: String(p.text == null ? '' : p.text).slice(0, PAGE_TEXT_MAX) }),
    }));
  function _trimPages(data) {
    const all = [];
    Object.values(data.messages || {}).forEach(list => (list || []).forEach(m => (m.pages || []).forEach(p => { if (p.text) all.push({ m, p }); })));
    let total = all.reduce((n, x) => n + x.p.text.length, 0);
    all.sort((a, b) => String(a.m.created_at).localeCompare(String(b.m.created_at)));
    for (const x of all) {
      if (total <= PAGES_TEXT_TOTAL) break;
      total -= x.p.text.length;
      delete x.p.text;
    }
  }

  // Only a reply's text, status, model, steps and search results, and the
  // pages a user's message linked, change after it is written.
  function updateMessage(chatId, id, patch) {
    const data = _read();
    const m = (data.messages[chatId] || []).find(x => x.id === id);
    if (!m) return null;
    if ('text' in patch) m.text = String(patch.text == null ? '' : patch.text);
    if ('model' in patch) m.model = patch.model || null;
    if ('status' in patch) { if (patch.status) m.status = patch.status; else delete m.status; }
    if ('steps' in patch) { const st = _steps(patch.steps); if (st.length) m.steps = st; else delete m.steps; }
    if ('sources' in patch) { const so = _sources(patch.sources); if (so.length) m.sources = so; else delete m.sources; }
    if ('suggest' in patch) {
      if (typeof patch.suggest === 'string' && patch.suggest && patch.suggest.length <= SUGGEST_MAX) m.suggest = patch.suggest;
      else delete m.suggest;
    }
    if ('pages' in patch) { const pg = _pages(patch.pages); if (pg.length) m.pages = pg; else delete m.pages; _trimPages(data); }
    if ('searchNote' in patch) { if (patch.searchNote) m.searchNote = String(patch.searchNote).slice(0, 20); else delete m.searchNote; }
    _write(data, { type: 'message', chatId, id });
    return m;
  }

  function removeMessage(chatId, id) {
    const data = _read();
    const list = data.messages[chatId];
    if (!list || !list.some(m => m.id === id)) return false;
    data.messages[chatId] = list.filter(m => m.id !== id);
    _write(data, { type: 'message', chatId, id, deleted: true });
    return true;
  }

  // A reply still on its way when the page went away never comes back:
  // it reads as stopped next time instead of waiting forever.
  function _settleStale(data) {
    let changed = false;
    Object.values(data.messages).forEach(list => (list || []).forEach(m => {
      if (m.status === 'pending') { m.status = 'stopped'; changed = true; }
    }));
    return changed;
  }

  function init() {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key !== _key()) return;
        _cache = null;
        _emit({ type: 'external' });
      });
    }
    if (typeof State !== 'undefined') {
      State.on('user', () => {
        if (_cacheKey === _key()) return;
        _cache = null;
        const data = _read();
        if (_settleStale(data)) _write(data, { type: 'external' });
        else _emit({ type: 'account' });
      });
    }
    const data = _read();
    if (_settleStale(data)) _write(data, { type: 'external' });
  }

  function _reset() { _cache = null; _cacheKey = null; }

  return {
    EVENT, TITLE_MAX, NAME_MAX,
    init, projects, project, createProject, renameProject, deleteProject,
    chats, chat, createChat, renameChat, setChatModel, setChatBrowse, moveChat, forkChat, deleteChat,
    messages, addMessage, updateMessage, removeMessage,
    _reset,
  };
})();
