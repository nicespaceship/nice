import { describe, it, expect, beforeEach, vi } from 'vitest';
import { installViewMocks, loadModule } from './helpers/view-harness.js';

installViewMocks();
loadModule('lib/two-step.js');

const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (payload) => 'x.' + b64(payload) + '.y';
const VERIFIED = { id: 'f1', factor_type: 'totp', status: 'verified', created_at: '2026-12-01T00:00:00Z' };
const flush = () => new Promise((r) => setTimeout(r));

const httpError = (body) => ({ message: 'Edge Function returned a non-2xx status code', context: { json: async () => body } });

function stubFns(reply) {
  const invoke = vi.fn(async (name, { body }) => reply(body));
  globalThis.SB.client.functions = { invoke };
  return invoke;
}

function stubMfa(overrides = {}) {
  const mfa = {
    listFactors: vi.fn(async () => ({ data: { all: [], totp: [] }, error: null })),
    enroll: vi.fn(async () => ({ data: { id: 'new', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg/>', secret: 'ABC123' } }, error: null })),
    unenroll: vi.fn(async () => ({ data: {}, error: null })),
    challengeAndVerify: vi.fn(async () => ({ data: {}, error: null })),
    ...overrides,
  };
  globalThis.SB.client = { auth: { mfa } };
  return mfa;
}

const type = (v) => { const i = document.querySelector('.two-step-code'); i.value = v; };
const submit = async () => { document.querySelector('.two-step-form').dispatchEvent(new Event('submit', { cancelable: true })); await flush(); };

beforeEach(() => { TwoStep.dismiss(); document.body.innerHTML = ''; TwoStep._test.reset(); });

describe('TwoStep.needsCode', () => {
  it('is true for an aal1 session on an account with a verified authenticator', () => {
    expect(TwoStep.needsCode({ access_token: jwt({ aal: 'aal1' }), user: { factors: [VERIFIED] } })).toBe(true);
  });
  it('is false once the session is aal2', () => {
    expect(TwoStep.needsCode({ access_token: jwt({ aal: 'aal2' }), user: { factors: [VERIFIED] } })).toBe(false);
  });
  it('is false with no verified authenticator, or no session', () => {
    expect(TwoStep.needsCode({ access_token: jwt({ aal: 'aal1' }), user: { factors: [{ ...VERIFIED, status: 'unverified' }] } })).toBe(false);
    expect(TwoStep.needsCode({ access_token: jwt({ aal: 'aal1' }), user: {} })).toBe(false);
    expect(TwoStep.needsCode(null)).toBe(false);
  });
  it('asks for the code when the token cannot be read', () => {
    expect(TwoStep.needsCode({ access_token: 'garbage', user: { factors: [VERIFIED] } })).toBe(true);
  });
});

describe('TwoStep.start', () => {
  it('removes an unfinished setup before adding a new one', async () => {
    const mfa = stubMfa({ listFactors: vi.fn(async () => ({ data: { all: [{ id: 'old', factor_type: 'totp', status: 'unverified' }, VERIFIED], totp: [VERIFIED] }, error: null })) });
    const s = await TwoStep.start();
    expect(mfa.unenroll).toHaveBeenCalledTimes(1);
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'old' });
    expect(mfa.enroll).toHaveBeenCalledWith(expect.objectContaining({ factorType: 'totp', issuer: 'La Forge' }));
    expect(s).toEqual({ id: 'new', qr: expect.stringContaining('data:image'), secret: 'ABC123' });
  });
});

describe('TwoStep.openSetup', () => {
  it('turns on after one good code and tells the page', async () => {
    const mfa = stubMfa();
    const heard = vi.fn();
    document.addEventListener(TwoStep.EVENT, heard);
    await TwoStep.openSetup();
    expect(document.querySelector('.two-step-secret').textContent).toBe('ABC123');
    type('123 456');
    await submit();
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'new', code: '123456' });
    expect(document.getElementById('two-step-setup')).toBeNull();
    expect(heard).toHaveBeenCalled();
    document.removeEventListener(TwoStep.EVENT, heard);
  });

  it('rejects a code that is not 6 digits without calling Supabase', async () => {
    const mfa = stubMfa();
    await TwoStep.openSetup();
    type('12');
    await submit();
    expect(mfa.challengeAndVerify).not.toHaveBeenCalled();
    expect(document.querySelector('.two-step-error').textContent).toContain('6-digit');
  });

  it('cancelling removes the unfinished setup', async () => {
    const mfa = stubMfa();
    await TwoStep.openSetup();
    document.querySelector('[data-cancel]').click();
    expect(document.getElementById('two-step-setup')).toBeNull();
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'new' });
  });

  it('escapes the setup key', async () => {
    stubMfa({ enroll: vi.fn(async () => ({ data: { id: 'n', totp: { qr_code: 'data:x', secret: '<img src=x onerror=alert(1)>' } }, error: null })) });
    await TwoStep.openSetup();
    expect(document.querySelector('.two-step-secret img')).toBeNull();
  });
});

describe('recovery codes', () => {
  const session = { access_token: jwt({ aal: 'aal1' }), user: { factors: [VERIFIED] } };

  it('setup shows ten new codes once two-step is on, and the page hears when they are saved', async () => {
    stubMfa();
    const codes = Array.from({ length: 10 }, (_, i) => `AAAA-BBBB-CCCC-000${i}`);
    const invoke = stubFns((b) => (b.action === 'generate' ? { data: { codes }, error: null } : { data: {}, error: null }));
    const heard = vi.fn();
    document.addEventListener(TwoStep.EVENT, heard);
    await TwoStep.openSetup();
    type('123456');
    await submit(); await flush();
    expect(invoke).toHaveBeenCalledWith('mfa-recovery', { body: { action: 'generate' } });
    const items = [...document.querySelectorAll('.two-step-codes li')].map((li) => li.textContent);
    expect(items).toEqual(codes);
    const calls = heard.mock.calls.length;
    document.querySelector('[data-done]').click();
    await flush();
    expect(document.getElementById('two-step-codes')).toBeNull();
    expect(heard.mock.calls.length).toBeGreaterThan(calls);
    document.removeEventListener(TwoStep.EVENT, heard);
  });

  it('setup still turns on, with a warning, when codes cannot be made', async () => {
    stubMfa();
    stubFns(() => ({ data: null, error: httpError({ error: 'boom' }) }));
    await TwoStep.openSetup();
    type('123456');
    await submit(); await flush();
    expect(document.getElementById('two-step-codes')).toBeNull();
    expect(Notify.send).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning', message: expect.stringContaining('Security') }));
  });

  it('escapes the codes', async () => {
    const p = TwoStep.showCodes(['<img src=x onerror=alert(1)>']);
    expect(document.querySelector('.two-step-codes img')).toBeNull();
    document.querySelector('[data-done]').click();
    await p;
  });

  it('a recovery code gets a held sign-in in and refreshes the session', async () => {
    stubMfa();
    const refreshSession = vi.fn(async () => ({ data: {}, error: null }));
    globalThis.SB.client.auth.refreshSession = refreshSession;
    const invoke = stubFns(() => ({ data: { ok: true }, error: null }));
    const p = TwoStep.ask(session);
    document.querySelector('[data-recover]').click();
    const recover = document.querySelector('.two-step-recover');
    expect(recover.hidden).toBe(false);
    expect(document.activeElement.id).toBe('two-step-recover-code');
    recover.querySelector('input').value = 'abcd-efgh-jkmn-pqrs';
    recover.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush(); await flush();
    expect(invoke).toHaveBeenCalledWith('mfa-recovery', { body: { action: 'use', code: 'abcd-efgh-jkmn-pqrs' } });
    expect(refreshSession).toHaveBeenCalled();
    await expect(p).resolves.toBe(true);
    expect(document.getElementById('two-step-ask')).toBeNull();
  });

  it('a wrong recovery code keeps the dialog open with the server\'s reason', async () => {
    stubMfa();
    stubFns(() => ({ data: null, error: httpError({ error: "That recovery code didn't work." }) }));
    const p = TwoStep.ask(session);
    document.querySelector('[data-recover]').click();
    const recover = document.querySelector('.two-step-recover');
    recover.querySelector('input').value = 'ABCDEFGHJKMNPQRS';
    recover.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush(); await flush();
    expect(recover.querySelector('.two-step-error').textContent).toBe("That recovery code didn't work.");
    expect(recover.querySelector('[type="submit"]').disabled).toBe(false);
    document.querySelector('[data-back]').click();
    expect(document.querySelector('.two-step-recover').hidden).toBe(true);
    document.querySelector('[data-signout]').click();
    await expect(p).resolves.toBe(false);
  });

  it('a spent code whose session refresh fails says to reload and keeps the dialog', async () => {
    stubMfa();
    globalThis.SB.client.auth.refreshSession = vi.fn(async () => ({ data: null, error: new Error('network') }));
    stubFns(() => ({ data: { ok: true }, error: null }));
    const p = TwoStep.ask(session);
    let settled = false;
    p.then(() => { settled = true; });
    document.querySelector('[data-recover]').click();
    const recover = document.querySelector('.two-step-recover');
    recover.querySelector('input').value = 'ABCDEFGHJKMNPQRS';
    recover.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush(); await flush();
    expect(recover.querySelector('.two-step-error').textContent).toContain('Reload the page');
    expect(recover.querySelector('input').disabled).toBe(true);
    expect(recover.querySelector('[data-back]').disabled).toBe(true);
    expect(document.getElementById('two-step-ask')).toBeTruthy();
    expect(settled).toBe(false);
  });

  it('a recovery code of the wrong length is refused without calling the server', async () => {
    stubMfa();
    const invoke = stubFns(() => ({ data: {}, error: null }));
    TwoStep.ask(session);
    document.querySelector('[data-recover]').click();
    const recover = document.querySelector('.two-step-recover');
    recover.querySelector('input').value = '1234';
    recover.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(invoke).not.toHaveBeenCalled();
    expect(recover.querySelector('.two-step-error').textContent).toContain('16');
  });
});

describe('TwoStep.ask', () => {
  const session = { access_token: jwt({ aal: 'aal1' }), user: { factors: [VERIFIED] } };

  it('resolves true once a code is accepted', async () => {
    const mfa = stubMfa();
    const p = TwoStep.ask(session);
    type('654321');
    await submit();
    await expect(p).resolves.toBe(true);
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f1', code: '654321' });
  });

  it('keeps the dialog open and says why when a code is wrong', async () => {
    stubMfa({ challengeAndVerify: vi.fn(async () => ({ data: null, error: new Error('Invalid TOTP code entered') })) });
    const p = TwoStep.ask(session);
    type('000000');
    await submit();
    expect(document.getElementById('two-step-ask')).toBeTruthy();
    expect(document.querySelector('.two-step-error').textContent).toBe('Invalid TOTP code entered');
    document.querySelector('[data-signout]').click();
    await expect(p).resolves.toBe(false);
  });

  it('gives a second caller the same answer instead of signing out', async () => {
    stubMfa();
    const a = TwoStep.ask(session);
    const b = TwoStep.ask(session);
    expect(b).toBe(a);
    expect(document.querySelectorAll('#two-step-ask')).toHaveLength(1);
    type('111111');
    await submit();
    await expect(b).resolves.toBe(true);
  });

  it('resolves false with no authenticator to ask for', async () => {
    await expect(TwoStep.ask({ user: { factors: [] } })).resolves.toBe(false);
  });
});

describe('TwoStep.gate', () => {
  const aal1 = { access_token: jwt({ aal: 'aal1' }), user: { id: 'u1', factors: [VERIFIED] } };
  const aal2 = { access_token: jwt({ aal: 'aal2' }), user: { id: 'u1', factors: [VERIFIED] } };
  const plain = { access_token: jwt({ aal: 'aal1' }), user: { id: 'u1', factors: [] } };

  it('lets in an account without two-step, keeping the event', () => {
    stubMfa();
    expect(TwoStep.gate(plain, 'SIGNED_IN')).toEqual({ hold: false, event: 'SIGNED_IN' });
    expect(document.getElementById('two-step-ask')).toBeNull();
  });

  it('holds an aal1 sign-in and asks for the code once, however many events arrive', () => {
    stubMfa();
    expect(TwoStep.gate(aal1, 'SIGNED_IN')).toEqual({ hold: true });
    expect(TwoStep.gate(aal1, 'TOKEN_REFRESHED')).toEqual({ hold: true });
    expect(TwoStep.gate(aal1, 'INITIAL_SESSION')).toEqual({ hold: true });
    expect(document.querySelectorAll('#two-step-ask')).toHaveLength(1);
  });

  it('reports the held sign-in as SIGNED_IN once the code is given', async () => {
    stubMfa();
    TwoStep.gate(aal1, 'SIGNED_IN');
    type('123456');
    await submit();
    expect(TwoStep.gate(aal2, 'MFA_CHALLENGE_VERIFIED')).toEqual({ hold: false, event: 'SIGNED_IN' });
    // Only once: the next event is itself.
    expect(TwoStep.gate(aal2, 'TOKEN_REFRESHED')).toEqual({ hold: false, event: 'TOKEN_REFRESHED' });
  });

  it('a reload held for a code is not turned into a fresh sign-in, even if SIGNED_IN arrives while held', async () => {
    stubMfa();
    TwoStep.gate(aal1, 'INITIAL_SESSION');
    TwoStep.gate(aal1, 'SIGNED_IN');
    type('123456');
    await submit();
    expect(TwoStep.gate(aal2, 'MFA_CHALLENGE_VERIFIED')).toEqual({ hold: false, event: 'MFA_CHALLENGE_VERIFIED' });
  });

  it('closes the dialog when the code was given in another tab, without signing out', async () => {
    stubMfa();
    const out = vi.fn();
    TwoStep.onSignOut(out);
    TwoStep.gate(aal1, 'SIGNED_IN');
    expect(TwoStep.gate(aal2, 'SIGNED_IN')).toEqual({ hold: false, event: 'SIGNED_IN' });
    await flush();
    expect(document.getElementById('two-step-ask')).toBeNull();
    expect(out).not.toHaveBeenCalled();
  });

  it('settles once when the code is verified and Supabase reports aal2 mid-verify', async () => {
    const mfa = stubMfa();
    mfa.challengeAndVerify.mockImplementation(async () => { TwoStep.gate(aal2, 'MFA_CHALLENGE_VERIFIED'); return { data: {}, error: null }; });
    const out = vi.fn();
    TwoStep.onSignOut(out);
    const p = TwoStep.ask(aal1);
    type('123456');
    await submit();
    await expect(p).resolves.toBe(true);
    expect(document.getElementById('two-step-ask')).toBeNull();
    expect(out).not.toHaveBeenCalled();
  });

  it('signs out once when the person chooses Sign out', async () => {
    stubMfa();
    const out = vi.fn();
    TwoStep.onSignOut(out);
    TwoStep.gate(aal1, 'SIGNED_IN');
    TwoStep.gate(aal1, 'TOKEN_REFRESHED');
    document.querySelector('[data-signout]').click();
    await flush();
    expect(out).toHaveBeenCalledTimes(1);
  });

  it('holds a fresh user whose factor the stored session did not know about', () => {
    stubMfa();
    // The first-load check: stored token, fresh user from the server.
    expect(TwoStep.gate({ access_token: jwt({ aal: 'aal1' }), user: { id: 'u1', factors: [VERIFIED] } }, 'INITIAL_SESSION').hold).toBe(true);
  });

  it('holds when there is a verified factor but no readable session', () => {
    stubMfa();
    expect(TwoStep.gate({ user: { id: 'u1', factors: [VERIFIED] } }, 'INITIAL_SESSION').hold).toBe(true);
  });

  it('a signed-out event is let through', () => {
    expect(TwoStep.gate(null, 'SIGNED_OUT')).toEqual({ hold: false, event: 'SIGNED_OUT' });
  });
});

describe('TwoStep.factor and turnOff', () => {
  it('factor returns the verified authenticator, and throws on error', async () => {
    stubMfa({ listFactors: vi.fn(async () => ({ data: { all: [VERIFIED], totp: [VERIFIED] }, error: null })) });
    await expect(TwoStep.factor()).resolves.toEqual(VERIFIED);
    stubMfa({ listFactors: vi.fn(async () => ({ data: null, error: new Error('offline') })) });
    await expect(TwoStep.factor()).rejects.toThrow('offline');
  });

  it('turnOff puts GoTrue\'s aal2 error in plain words', async () => {
    stubMfa({ unenroll: vi.fn(async () => ({ data: null, error: new Error('AAL2 required to unenroll verified factor') })) });
    await expect(TwoStep.turnOff('f1')).rejects.toThrow('Enter your code first');
  });

  it('start reports an enroll failure', async () => {
    stubMfa({ enroll: vi.fn(async () => ({ data: null, error: new Error('MFA is disabled') })) });
    await expect(TwoStep.start()).rejects.toThrow('MFA is disabled');
  });
});
