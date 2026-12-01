/* ═══════════════════════════════════════════════════════════════════
   TwoStep — two-step sign-in with an authenticator app (Supabase TOTP)

   Turning it on adds a TOTP factor to the account; once it is verified,
   this app asks for a code after every sign-in before it lets the
   account in: nice.js runs every session it gets through gate. The
   Security page turns it on and off.

   The database (the mfa_required policies) and the edge functions turn
   away a session that owes its code too; this gate is what asks for it.
   This copy only asks for the code: two-step is turned on and off in
   La Forge (LaForgeOS/laforge), which owns the module.

   Recovery codes: Supabase Auth has none for app accounts, so the
   mfa-recovery edge function keeps ten single-use codes per account,
   made when two-step is turned on. Using one turns two-step off and signs
   out the account's other sessions; Supabase can't otherwise let in a
   session that has no code.

   gate and needsCode read the session they are given and never await
   Supabase, so they are safe inside onAuthStateChange, where awaiting the
   client would wait on the auth lock forever.
═══════════════════════════════════════════════════════════════════ */

const TwoStep = (() => {
  const EVENT = 'nice:two-step';
  const NAME = 'Authenticator app';

  const _mfa = () => (typeof SB !== 'undefined' && SB.client && SB.client.auth && SB.client.auth.mfa) || null;
  const _emit = () => document.dispatchEvent(new CustomEvent(EVENT));
  const _verified = (user) => ((user && user.factors) || []).filter(f => f.factor_type === 'totp' && f.status === 'verified');

  function _aal(session) {
    try {
      const part = String(session && session.access_token || '').split('.')[1];
      if (!part) return null;
      const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
      return JSON.parse(json).aal || null;
    } catch { return null; }
  }

  /** The account has an authenticator app but this session has not given its code yet. */
  function needsCode(session) {
    return !!(session && session.user && _verified(session.user).length && _aal(session) !== 'aal2');
  }

  /** The verified authenticator, or null. Reads the account from the server. */
  async function factor() {
    const mfa = _mfa();
    if (!mfa) return null;
    const { data, error } = await mfa.listFactors();
    if (error) throw error;
    return (data && data.totp && data.totp[0]) || null;
  }

  // GoTrue's own words for a session that has not given its code.
  const _plain = (err) => (err && /aal2/i.test(err.message || '')) ? new Error('Enter your code first: reload the page and sign in again.') : err;

  async function _verify(factorId, code) {
    const mfa = _mfa();
    if (!mfa) throw new Error('Sign-in is not available right now.');
    const { error } = await mfa.challengeAndVerify({ factorId, code: String(code).replace(/\s+/g, '') });
    if (error) throw error;
  }

  /* Starts adding an authenticator: a new unverified factor with its QR code
     and setup key. A setup that was left unfinished is removed first, so they
     never pile up on the account. */
  async function start() {
    const mfa = _mfa();
    if (!mfa) throw new Error('Sign-in is not available right now.');
    const { data: list, error: listErr } = await mfa.listFactors();
    if (listErr) throw listErr;
    for (const f of (list && list.all) || []) {
      if (f.factor_type === 'totp' && f.status !== 'verified') await mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await mfa.enroll({ factorType: 'totp', friendlyName: NAME, issuer: 'La Forge' });
    if (error) throw error;
    return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
  }

  async function finish(factorId, code) { await _verify(factorId, code); _emit(); }

  async function _recovery(action, extra) {
    const fns = typeof SB !== 'undefined' && SB.client && SB.client.functions;
    if (!fns) throw new Error('Sign-in is not available right now.');
    const { data, error } = await fns.invoke('mfa-recovery', { body: Object.assign({ action }, extra || {}) });
    if (error) {
      let msg = '';
      try { msg = (await error.context.json()).error || ''; } catch { /* not JSON */ }
      throw new Error(msg || 'Something went wrong. Try again.');
    }
    return data || {};
  }

  /** { left, total } recovery codes for the signed-in account. */
  function recoveryStatus() { return _recovery('status'); }

  /** Ten new recovery codes; the old ones stop working. */
  async function newCodes() { return (await _recovery('generate')).codes || []; }

  /* Spends a recovery code for a session that owes its code: two-step goes
     off, so the refreshed session no longer needs one and the gate lets it
     in on the auth event the refresh fires. */
  async function useCode(code) {
    await _recovery('use', { code: String(code) });
    _emit();
    const auth = SB.client && SB.client.auth;
    let refreshed = false;
    try { refreshed = !!(auth && auth.refreshSession && !(await auth.refreshSession()).error); } catch { /* below */ }
    if (!refreshed) {
      const err = new Error('Your recovery code worked and two-step sign-in is off. Reload the page to continue.');
      err.spent = true;
      throw err;
    }
  }

  async function turnOff(factorId) {
    const mfa = _mfa();
    if (!mfa) throw new Error('Sign-in is not available right now.');
    const { error } = await mfa.unenroll({ factorId });
    if (error) throw _plain(error);
    _emit();
  }

  const _esc = (s) => Utils.esc(s);
  let _returnTo = null;
  let _returnId = '';

  function _open(id, title, body) {
    document.getElementById(id)?.remove();
    _returnTo = document.activeElement;
    _returnId = (_returnTo && _returnTo.id) || '';
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-overlay open two-step-overlay" id="${id}">
        <div class="modal-box two-step-box" role="dialog" aria-modal="true" aria-labelledby="${id}-title">
          <div class="modal-hdr"><h2 class="modal-title" id="${id}-title">${title}</h2></div>
          <div class="modal-body">${body}</div>
        </div>
      </div>`);
    const dlg = document.getElementById(id);
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const f = [...dlg.querySelectorAll('button, input, a[href]')].filter(x => !x.disabled && !x.closest('[hidden]'));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    return dlg;
  }

  function _close(dlg) {
    dlg.remove();
    // A page that repainted keeps the button under the same id.
    const back = (_returnTo && _returnTo.isConnected) ? _returnTo : (_returnId && document.getElementById(_returnId));
    if (back) back.focus();
    _returnTo = null;
    _returnId = '';
  }

  /* Shows new recovery codes once, with Copy and Download. Resolves when
     the person closes it. */
  function showCodes(codes) {
    return new Promise((resolve) => {
      const list = codes.map(c => `<li>${_esc(c)}</li>`).join('');
      const dlg = _open('two-step-codes', 'Save your recovery codes', `
        <div class="two-step-form">
          <p class="settings-row-desc">If you lose your phone, a recovery code gets you back in. Each one works once, and using one turns two-step sign-in off until you set it up again. Keep them somewhere safe, like a password manager. You won't see them again.</p>
          <ul class="two-step-codes">${list}</ul>
          <p class="two-step-error" role="status" aria-live="polite"></p>
          <div class="two-step-actions">
            <button type="button" class="btn btn-sm" data-copy>Copy</button>
            <button type="button" class="btn btn-sm" data-download>Download</button>
            <button type="button" class="btn btn-sm btn-primary" data-done>Done</button>
          </div>
        </div>`);
      const text = 'La Forge recovery codes\n\n' + codes.join('\n') + '\n';
      const note = dlg.querySelector('.two-step-error');
      dlg.querySelector('[data-copy]').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(text); note.textContent = 'Copied.'; }
        catch { note.textContent = 'Could not copy. Select the codes and copy them yourself.'; }
      });
      dlg.querySelector('[data-download]').addEventListener('click', () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        a.download = 'la-forge-recovery-codes.txt';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      });
      const done = dlg.querySelector('[data-done]');
      done.addEventListener('click', () => { _close(dlg); resolve(); });
      done.focus();
    });
  }

  const _codeField = (id) => `
    <label class="two-step-label" for="${id}">Code from your authenticator app</label>
    <input class="two-step-code" id="${id}" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="8" required aria-describedby="${id}-error">
    <p class="two-step-error" id="${id}-error" role="alert"></p>`;

  function _wire(dlg, run) {
    const form = dlg.querySelector('form');
    const input = form.querySelector('.two-step-code');
    const err = form.querySelector('.two-step-error');
    const submit = form.querySelector('[type="submit"]');
    input.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!/^\d{6}$/.test(input.value.replace(/\s+/g, ''))) { err.textContent = 'Enter the 6-digit code.'; input.focus(); return; }
      submit.disabled = true;
      err.textContent = '';
      try { await run(input.value); }
      catch (x) {
        submit.disabled = false;
        err.textContent = (x && x.message) || 'That code did not work. Try the newest one.';
        input.select();
      }
    });
  }

  /* Turn on: scan the QR code (or type the setup key), then confirm one code. */
  async function openSetup() {
    const s = await start();
    const dlg = _open('two-step-setup', 'Turn on two-step sign-in', `
      <form class="two-step-form" novalidate>
        <p class="settings-row-desc">Each time you sign in, La Forge will ask for a code from your authenticator app, and your account's data stays locked until you enter it. Scan this with an authenticator app, such as Google Authenticator, 1Password or Authy.</p>
        <img class="two-step-qr" src="${Utils.escAttr(s.qr)}" alt="QR code for your authenticator app" width="180" height="180">
        <p class="settings-row-desc">Or type this setup key into the app: <code class="two-step-secret">${_esc(s.secret)}</code>. Keep it somewhere safe: it adds La Forge to a new phone.</p>
        ${_codeField('two-step-setup-code')}
        <div class="two-step-actions">
          <button type="button" class="btn btn-sm" data-cancel>Cancel</button>
          <button type="submit" class="btn btn-sm btn-primary">Turn on</button>
        </div>
      </form>`);
    dlg.querySelector('[data-cancel]').addEventListener('click', () => { _close(dlg); _mfa()?.unenroll({ factorId: s.id }).catch(() => {}); });
    _wire(dlg, async (code) => {
      await finish(s.id, code);
      _close(dlg);
      let codes = [];
      try { codes = await newCodes(); } catch { /* told below */ }
      if (codes.length) { await showCodes(codes); _emit(); }
      if (typeof Notify !== 'undefined') {
        Notify.send(codes.length
          ? { title: 'Two-step sign-in is on', message: 'La Forge will ask for a code each time you sign in.', type: 'success' }
          : { title: 'Two-step sign-in is on', message: 'Recovery codes could not be made. Make them in Security, so a lost phone does not lock you out.', type: 'warning' });
      }
    });
  }

  /* After a sign-in: the account is let in only once a code is accepted.
     Signing out is the only other way out of this dialog. Resolves true
     when the code was accepted, false when the person chose to sign out.
     A second ask while the dialog is open gets the same answer. */
  let _pending = null;
  function ask(session) {
    const f = _verified(session && session.user)[0];
    if (!f) return Promise.resolve(false);
    if (_pending) return _pending;
    _pending = new Promise((resolve) => {
      const factorId = f.id;
      const dlg = _open('two-step-ask', 'Enter your code', `
        <form class="two-step-form" novalidate>
          <p class="settings-row-desc">Two-step sign-in is on for this account. Open your authenticator app and enter the code it shows for La Forge.</p>
          ${_codeField('two-step-ask-code')}
          <div class="two-step-actions">
            <button type="button" class="btn btn-sm two-step-alt" data-recover>Use a recovery code</button>
            <button type="button" class="btn btn-sm" data-signout>Sign out</button>
            <button type="submit" class="btn btn-sm btn-primary">Continue</button>
          </div>
        </form>
        <form class="two-step-form two-step-recover" novalidate hidden>
          <p class="settings-row-desc">Enter one of the recovery codes you saved when you turned on two-step sign-in. It turns two-step sign-in off and signs you out everywhere else, so set it up again afterwards.</p>
          <label class="two-step-label" for="two-step-recover-code">Recovery code</label>
          <input class="two-step-code" id="two-step-recover-code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" required aria-describedby="two-step-recover-code-error">
          <p class="two-step-error" id="two-step-recover-code-error" role="alert"></p>
          <div class="two-step-actions">
            <button type="button" class="btn btn-sm" data-back>Back</button>
            <button type="submit" class="btn btn-sm btn-primary">Use code</button>
          </div>
        </form>`);
      // Supabase fires MFA_CHALLENGE_VERIFIED inside _verify, so the gate may
      // already have dismissed this dialog when _verify returns.
      let done = false;
      const settle = (ok) => { if (done) return; done = true; _close(dlg); resolve(ok); };
      _settle = settle;
      dlg.querySelector('[data-signout]').addEventListener('click', () => settle(false));
      _wire(dlg, async (code) => { await _verify(factorId, code); settle(true); });
      const [askForm, recoverForm] = dlg.querySelectorAll('form');
      const swap = (toRecover) => {
        askForm.hidden = toRecover;
        recoverForm.hidden = !toRecover;
        (toRecover ? recoverForm : askForm).querySelector('input').focus();
      };
      dlg.querySelector('[data-recover]').addEventListener('click', () => swap(true));
      dlg.querySelector('[data-back]').addEventListener('click', () => swap(false));
      const rInput = recoverForm.querySelector('input');
      const rErr = recoverForm.querySelector('.two-step-error');
      const rSubmit = recoverForm.querySelector('[type="submit"]');
      recoverForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (rInput.value.replace(/[^0-9a-z]/gi, '').length !== 16) { rErr.textContent = 'A recovery code has 16 letters and numbers.'; rInput.focus(); return; }
        rSubmit.disabled = true;
        rErr.textContent = '';
        try {
          await useCode(rInput.value);
          settle(true);
          if (typeof Notify !== 'undefined') Notify.send({ title: 'Two-step sign-in is off', message: 'You used a recovery code. Turn two-step sign-in on again in Security.', type: 'warning' });
        } catch (x) {
          rErr.textContent = (x && x.message) || 'That recovery code did not work.';
          // A spent code can't be used again: leave reloading as the way on.
          if (x && x.spent) { rInput.disabled = true; recoverForm.querySelector('[data-back]').disabled = true; return; }
          rSubmit.disabled = false;
          rInput.select();
        }
      });
    }).finally(() => { _pending = null; _settle = null; });
    return _pending;
  }
  let _settle = null;

  /** Closes an open code dialog as answered: the session got its code some
      other way (another tab), or no longer needs one. */
  function dismiss() { if (_settle) _settle(true); }

  /* ── The gate: nice.js hands it every session it gets ──
     Returns { hold: true } while the session must wait for its code, else
     { hold: false, event }. A sign-in held back for a code is reported as
     SIGNED_IN when it is let in, so the app treats it as the fresh sign-in
     it was. Choosing Sign out in the dialog calls onSignOut once. */
  let _held = false;
  let _heldSignIn = false;
  let _onSignOut = () => {};

  function onSignOut(fn) { _onSignOut = fn; }

  function gate(session, event) {
    if (session && session.user && needsCode(session)) {
      if (!_held) { _held = true; _heldSignIn = event === 'SIGNED_IN'; }
      if (!_pending) ask(session).then(ok => { if (!ok) _onSignOut(); });
      return { hold: true };
    }
    dismiss();
    const out = (_held && _heldSignIn && session && session.user) ? 'SIGNED_IN' : event;
    _held = false;
    _heldSignIn = false;
    return { hold: false, event: out };
  }

  return { EVENT, needsCode, gate, onSignOut, dismiss, factor, start, finish, turnOff, openSetup, ask,
    recoveryStatus, newCodes, useCode, showCodes,
    _test: { aal: _aal, reset: () => { _held = false; _heldSignIn = false; _onSignOut = () => {}; } } };
})();
