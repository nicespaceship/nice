import { describe, it, expect, beforeEach, vi } from 'vitest';

// CommandPalette is loaded globally by setup.js

describe('CommandPalette', () => {
  it('should be defined with expected methods', () => {
    expect(globalThis.CommandPalette).toBeDefined();
    expect(typeof globalThis.CommandPalette.init).toBe('function');
    expect(typeof globalThis.CommandPalette.open).toBe('function');
    expect(typeof globalThis.CommandPalette.close).toBe('function');
  });

  describe('_fuzzyScore (via search behavior)', () => {
    // We can't directly access _fuzzyScore, but we can test it by
    // checking search results via init/open/search sequence
    // Instead, let's test the exported fuzzy scoring through behavior

    it('should have ROUTES and ACTIONS internally', () => {
      // The module should expose init, open, close at minimum
      expect(typeof CommandPalette.init).toBe('function');
    });
  });
});

describe('CommandPalette fuzzyScore', () => {
  const fuzzyScore = (q, t) => CommandPalette._fuzzyScore(q, t);

  it('should return 1 for empty query', () => {
    expect(fuzzyScore('', 'Home')).toBe(1);
  });

  it('should score exact substring match high', () => {
    const score = fuzzyScore('home', 'Home dashboard mission control');
    expect(score).toBe(19); // whole word: 15 + query.length(4)
    expect(fuzzyScore('dash', 'Home dashboard mission control')).toBe(14); // inside a word: 10 + 4
  });

  it('should score fuzzy match based on character count', () => {
    const score = fuzzyScore('hmc', 'Home dashboard mission control');
    expect(score).toBe(3); // Matched 3 chars fuzzy
  });

  it('should return 0 for no match', () => {
    const score = fuzzyScore('xyz', 'Home');
    expect(score).toBe(0);
  });

  it('should be case insensitive on text side', () => {
    // fuzzyScore lowercases text but expects pre-lowercased query (done in _search)
    const score = fuzzyScore('home', 'Home Dashboard');
    expect(score).toBeGreaterThan(0);
  });

  it('should prefer longer substring matches', () => {
    const short = fuzzyScore('age', 'Agents list manage');
    const long = fuzzyScore('agents', 'Agents list manage');
    expect(long).toBeGreaterThan(short);
  });

  it('should handle partial fuzzy matches', () => {
    const score = fuzzyScore('agnt', 'agent');
    expect(score).toBe(4); // All 4 chars matched fuzzy
  });

  it('should return 0 for impossible fuzzy match', () => {
    const score = fuzzyScore('zzz', 'agent');
    expect(score).toBe(0);
  });
});

describe('CommandPalette data-result routing', () => {
  beforeEach(() => State._reset());

  it('routes agent results to the registered /bridge/agents/:id detail route', () => {
    State.set('agents', [{ id: 'a1', name: 'Marketing Agent', role: 'Marketing' }]);
    const hit = CommandPalette._search('marketing').find(r => r.label === 'Marketing Agent');
    expect(hit).toBeDefined();
    expect(hit.path).toBe('/bridge/agents/a1');
  });

  it('routes spaceship results to the registered /bridge/spaceships/:id detail route', () => {
    State.set('spaceships', [{ id: 's1', name: 'Galley' }]);
    const hit = CommandPalette._search('galley').find(r => r.label === 'Galley');
    expect(hit).toBeDefined();
    expect(hit.path).toBe('/bridge/spaceships/s1');
  });

  it('never emits unregistered /blueprints/*/:id paths that resolve to Page Not Found', () => {
    State.set('agents', [{ id: 'a1', name: 'Ops Agent', role: 'Ops' }]);
    State.set('spaceships', [{ id: 's1', name: 'Ops Ship' }]);
    const results = CommandPalette._search('ops');
    expect(results.every(r => !/^\/blueprints\/(agents|spaceships)\/[^/]+$/.test(r.path || ''))).toBe(true);
  });
});

describe('CommandPalette Space and Ship entries', () => {
  const labels = (q) => CommandPalette._search(q).map(r => r.label);

  it('lists Space first for "space" and Ship first for "ship"', () => {
    CommandPalette.init();
    expect(labels('space')[0]).toBe('Space');
    expect(labels('ship')[0]).toBe('Ship');
    expect(labels('outbox')[0]).toBe('Ship');
    expect(labels('chat')[0]).toBe('Space');
    expect(labels('models')[0]).toBe('Space');
    expect(labels('approvals')[0]).toBe('Ship');
  });

  it('still finds them from the first letters', () => {
    CommandPalette.init();
    expect(labels('spa')).toContain('Space');
    expect(labels('shi')).toContain('Ship');
  });
});

describe('CommandPalette NICE chats and projects', () => {
  // ChatStore is not part of the shared setup; a stand-in with the same API.
  const data = {
    projects: [{ id: 'p1', name: 'Launch <b>plan</b>' }],
    chats: [
      { id: 'c1', project_id: 'p1', title: 'Pricing ideas' },
      { id: 'c2', project_id: null, title: 'Morning notes' },
    ],
    messages: { c1: [{ text: 'What should Pro cost?' }], c2: [{ text: 'Remember the quarterly budget review' }] },
  };
  beforeEach(() => {
    State._reset();
    globalThis.ChatStore = {
      projects: () => data.projects,
      chats: () => data.chats,
      messages: (id) => data.messages[id] || [],
    };
  });

  it('finds a chat by its title and opens it', () => {
    const hit = CommandPalette._search('pricing').find(r => r.label === 'Pricing ideas');
    expect(hit).toMatchObject({ path: '/chat/c1', type: 'chat' });
  });

  it('finds a project by its name and opens its page', () => {
    const hit = CommandPalette._search('launch').find(r => r.path === '/project/p1');
    expect(hit).toMatchObject({ meta: 'Project' });
  });

  it('finds a chat by words inside it, below any title match', () => {
    const results = CommandPalette._search('budget');
    const hit = results.find(r => r.path === '/chat/c2');
    expect(hit).toBeDefined();
    expect(hit.score).toBeLessThan(10);
  });

  it('lists the most recent chats first when the box is empty', () => {
    const results = CommandPalette._search('');
    expect(results.slice(0, 2).map(r => r.path)).toEqual(['/chat/c1', '/chat/c2']);
  });

  it('escapes a project name shown beside its chat', () => {
    CommandPalette.init();
    CommandPalette._search('pricing');
    const row = [...document.querySelectorAll('.cmd-result')].find(el => el.textContent.includes('Pricing ideas'));
    expect(row.querySelector('.cmd-result-type').innerHTML).toBe('Launch &lt;b&gt;plan&lt;/b&gt;');
  });
});

describe('CommandPalette chat ranking', () => {
  beforeEach(() => {
    State._reset();
    globalThis.ChatStore = { projects: () => [], chats: () => [{ id: 'c9', project_id: null, title: 'Roadmap for the team' }], messages: () => [] };
  });
  it('puts a chat whose title matches above a command that matches as well', () => {
    // "team" is a whole word in the chat title and in Team Designer's keywords.
    expect(CommandPalette._search('team')[0].path).toBe('/chat/c9');
  });
});

describe('CommandPalette chat search edges', () => {
  beforeEach(() => {
    State._reset();
    globalThis.ChatStore = {
      projects: () => [],
      chats: () => [{ id: 'c1', project_id: null, title: 'Build a user guide' }, { id: 'c2', project_id: null, title: 'Open settings' }],
      messages: (id) => id === 'c1' ? [{ text: 'an ox ran' }] : [],
    };
  });
  it('needs the typed text in a title, not scattered letters', () => {
    expect(CommandPalette._search('bdg').some(r => r.type === 'chat')).toBe(false);
  });
  it('skips message text for queries under three letters', () => {
    expect(CommandPalette._search('ox').some(r => r.path === '/chat/c1')).toBe(false);
    expect(CommandPalette._search('ran').some(r => r.path === '/chat/c1')).toBe(true);
  });
  it('keeps a command named exactly what was typed above a chat that mentions it', () => {
    const results = CommandPalette._search('settings');
    expect(results[0].label).toBe('Settings');
    expect(results.some(r => r.path === '/chat/c2')).toBe(true);
  });
});
