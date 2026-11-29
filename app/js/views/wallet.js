/* ═══════════════════════════════════════════════════════════════════
   NICE — Wallet View
   Subscription cards (Pro, Claude add-on, Premium add-on),
   per-pool token balances, top-up packages (Pro-only),
   transaction history. Rendered as a tab inside Security.

   Self-hosters with `window.NICE_CONFIG = { paywallEnabled: false }`
   see a banner explaining that billing is disabled.
═══════════════════════════════════════════════════════════════════ */

const WalletView = (() => {
  const title = 'Wallet';
  const _esc = Utils.esc;

  // Capitalize a pool id for display ("standard" → "Standard"). Use everywhere
  // the pool name is shown to the user so balance cards, top-up cards, and
  // transaction rows stay in sync.
  const _poolLabel = (pool) => {
    const id = String(pool || 'standard');
    return id.charAt(0).toUpperCase() + id.slice(1);
  };

  /* ── Wait for State.token_balance to populate ──
     Fetched by nice.js on startup; wallet first paint needs to wait
     for that or the pools render as zeros. Resolves as soon as the
     key appears, or after 3s to avoid blocking the UI indefinitely. */
  function _awaitBalance() {
    return new Promise((resolve) => {
      if (typeof State === 'undefined') return resolve();
      if (State.get('token_balance')) return resolve();
      const start = Date.now();
      const iv = setInterval(() => {
        if (State.get('token_balance') || Date.now() - start > 3000) {
          clearInterval(iv);
          resolve();
        }
      }, 50);
    });
  }

  /* ── Top-up Packages — sourced from StripeConfig SSOT ────────
     All 6 packs live in app/js/lib/stripe-config.js with real
     live-mode product/price/payment-link IDs. Wallet just renders
     whatever StripeConfig exposes. */
  function _getTopUps() {
    if (typeof StripeConfig === 'undefined') return [];
    return StripeConfig.listTopUps().map(t => ({
      id: t.id,
      pool: t.pool,
      name: t.name,
      tokens: t.tokens,
      price: '$' + t.price.toFixed(2),
      desc: t.desc,
      badge: t.badge || '',
      url: t.paymentLinkUrl,
    }));
  }

  /* ── Render ─────────────────────────────────────────────────── */
  async function render(el) {
    // Await subscription + balance before first paint so token pools and
    // plan gating reflect the actual server state. On a fresh reload
    // State.token_balance is empty until nice.js finishes loading; the
    // wallet used to paint zeros before the fetch landed. Same story for
    // subscription — without the await, isPro() returned false on reload
    // and everything rendered as "Pro required".
    let sub = null;
    if (typeof Subscription !== 'undefined' && Subscription.getSubscription) {
      try { sub = await Subscription.getSubscription(); } catch { /* ignore */ }
    }
    try { await _awaitBalance(); } catch { /* ignore */ }

    const user = State.get('user');
    const balance = State.get('token_balance') || {};
    const pools = balance.pools || {};
    const isPro = typeof Subscription !== 'undefined' && Subscription.isPro && Subscription.isPro();
    const userAddons = typeof Subscription !== 'undefined' && Subscription.getAddons ? Subscription.getAddons() : [];
    const paywallEnabled = typeof Subscription !== 'undefined' && Subscription.paywallEnabled ? Subscription.paywallEnabled() : true;
    // A past_due subscriber aggregates to plan='free', so isPro() is false and
    // the only billing-portal control (Cancel Pro) would never render — leaving
    // them no way to fix their card. Surface a dedicated recovery banner.
    const pastDue = !!(sub && sub.status === 'past_due');

    el.innerHTML = `
      <div class="wallet-wrap">

        ${!paywallEnabled ? `
        <div class="wallet-self-host-banner">
          <strong>Self-hosted:</strong> Billing is disabled via <code>window.NICE_CONFIG.paywallEnabled = false</code>.
          Every user has full Pro access with both add-ons. Stripe checkout buttons are decorative.
        </div>
        ` : ''}

        ${pastDue ? `
        <div class="wallet-past-due-banner">
          <span><strong>Payment failed.</strong> Your last NICE Pro payment didn't go through, so Pro features are paused. Update your card to restore them.</span>
          <button class="btn btn-sm btn-primary" data-action="fix-billing">Update payment method</button>
        </div>
        ` : ''}

        <!-- Plan Cards: Free / Pro / Pro+Claude / Pro+Premium -->
        <div class="wallet-section">
          <h3 class="wallet-section-title">Plans</h3>
          <div class="wallet-plan-grid">
            ${_renderPlanCard('free', isPro)}
            ${_renderPlanCard('pro', isPro)}
            ${_renderAddonCard('claude', isPro, userAddons)}
            ${_renderAddonCard('premium', isPro, userAddons)}
          </div>
        </div>

        <!-- Per-pool Token Balances (Pro users only) -->
        ${isPro ? `
        <div class="wallet-section">
          <h3 class="wallet-section-title">Token Balance</h3>
          <div class="wallet-balance-grid">
            ${_renderPoolBalance('standard', pools, true)}
            ${userAddons.includes('claude')  ? _renderPoolBalance('claude',  pools, true) : ''}
            ${userAddons.includes('premium') ? _renderPoolBalance('premium', pools, true) : ''}
          </div>
        </div>
        ` : ''}

        <!-- Top-up Packages (Pro only) -->
        <div class="wallet-section">
          <h3 class="wallet-section-title">Token Top-ups</h3>
          ${!isPro ? `
            <p class="wallet-locked-note">🔒 Subscribe to Pro to buy token top-ups.</p>
          ` : `
            <div class="wallet-topup-grid">
              ${_getTopUps().filter(t => _topupVisibleForUser(t, userAddons)).map(t => _renderTopUp(t)).join('')}
            </div>
          `}
        </div>

        <!-- How It Works -->
        <div class="wallet-section">
          <h3 class="wallet-section-title">How Tokens Work</h3>
          <div class="wallet-info-grid">
            <div class="wallet-info-card">
              <span class="wallet-info-icon"><svg class="icon" fill="none" stroke="currentColor" stroke-width="1.5" style="width:24px;height:24px"><use href="#icon-sparkle"/></svg></span>
              <span class="wallet-info-title">Free models</span>
              <span class="wallet-info-desc">Gemini 3.5 Flash-Lite is always free. No tokens consumed.</span>
            </div>
            <div class="wallet-info-card">
              <span class="wallet-info-icon"><svg class="icon" fill="none" stroke="currentColor" stroke-width="1.5" style="width:24px;height:24px"><use href="#icon-zap"/></svg></span>
              <span class="wallet-info-title">Weighted by model</span>
              <span class="wallet-info-desc">1 token ≈ 1 standard message. Sonnet = ${TokenConfig.weightFor('claude-4-6-sonnet')} tokens. Opus = ${TokenConfig.weightFor('claude-4-7-opus')}. GPT-6.2 Sol = ${TokenConfig.weightFor('openai-o3')}.</span>
            </div>
            <div class="wallet-info-card">
              <span class="wallet-info-icon"><svg class="icon" fill="none" stroke="currentColor" stroke-width="1.5" style="width:24px;height:24px"><use href="#icon-bot"/></svg></span>
              <span class="wallet-info-title">Allowance + top-ups</span>
              <span class="wallet-info-desc">Monthly allowance burns first. Top-ups never expire.</span>
            </div>
          </div>
        </div>

        ${user ? `
        <div class="wallet-section">
          <h3 class="wallet-section-title">Recent Activity</h3>
          <div class="wallet-transactions" id="wallet-transactions">
            <p class="text-muted" style="font-size:.75rem">Loading transactions...</p>
          </div>
        </div>
        ` : ''}
      </div>
    `;

    if (user) _loadTransactions();
    _bindEvents(el);
  }

  /* ── Plan / Add-on cards ──────────────────────────────────────── */
  function _renderPlanCard(planId, isPro) {
    const plan = Subscription?.PLANS?.[planId] || {};
    const isCurrent = (planId === 'pro' && isPro) || (planId === 'free' && !isPro);
    const price = plan.price === 0 ? 'Free' : `$${plan.price}/mo`;
    const capacity = plan.ships || '';
    // Free card is purely informational — no button. Current plan is
    // indicated by the highlighted border (wallet-plan-current).
    // Pro card shows either Cancel (for Pro users) or Upgrade (for Free).
    let button = '';
    if (planId === 'pro') {
      if (isPro) {
        button = `<button class="btn btn-sm btn-primary" data-action="cancel-pro">Cancel Pro</button>`;
      } else {
        button = `<button class="btn btn-sm btn-primary" data-action="subscribe-pro">Upgrade to Pro</button>`;
      }
    }
    return `
      <div class="wallet-plan-card ${isCurrent ? 'wallet-plan-current' : ''}" data-plan="${planId}">
        ${plan.icon ? `<div class="wallet-plan-icon">${plan.icon}</div>` : ''}
        <div class="wallet-plan-name">${_esc(plan.label || planId)}</div>
        <div class="wallet-plan-price">${price}</div>
        <div class="wallet-plan-slots">${_esc(capacity)}</div>
        <p class="wallet-plan-desc">${_esc(plan.desc || '')}</p>
        ${button}
      </div>
    `;
  }

  function _renderAddonCard(addonId, isPro, userAddons) {
    const addon = Subscription?.ADDONS?.[addonId] || {};
    const isActive = userAddons.includes(addonId);
    // Each add-on owns its own cancel button when active, since each
    // is a separate Stripe subscription. Inactive add-on shows Add.
    let action = '';
    let label  = 'Pro required';
    // Check isActive first: an active add-on is its own Stripe subscription, so
    // it stays cancelable even after Pro lapses (the orphan state). Gating it
    // behind isPro trapped the user, billed for an add-on with no in-app cancel.
    if (isActive) {
      action = 'cancel-' + addonId; label = 'Cancel add-on';
    } else if (!isPro) {
      action = ''; label = 'Pro required';
    } else {
      action = 'add-' + addonId; label = 'Add ($' + addon.price + '/mo)';
    }
    const disabled = !action;
    return `
      <div class="wallet-plan-card wallet-addon-card ${isActive ? 'wallet-plan-current' : ''}" data-addon="${addonId}">
        ${addon.icon ? `<div class="wallet-plan-icon">${addon.icon}</div>` : ''}
        <div class="wallet-plan-name">${_esc(addon.label || addonId)} add-on</div>
        <div class="wallet-plan-price">+$${addon.price}/mo</div>
        <div class="wallet-plan-slots">${_esc('Add-on for Pro')}</div>
        <p class="wallet-plan-desc">${_esc(addon.desc || '')}</p>
        <button class="btn btn-sm btn-primary" data-action="${action}" ${disabled ? 'disabled' : ''}>
          ${_esc(label)}
        </button>
      </div>
    `;
  }

  /* ── Per-pool balance row ──────────────────────────────────────── */
  function _renderPoolBalance(poolId, pools, _entitled) {
    const p = pools?.[poolId] || { allowance: 0, used: 0, purchased: 0 };
    const allowanceLeft = Math.max(0, (p.allowance || 0) - (p.used || 0));
    const total = allowanceLeft + (p.purchased || 0);
    const allowance = TokenConfig.monthlyAllowance(poolId);
    const pct = allowance > 0 ? Math.min(100, Math.round((allowanceLeft / allowance) * 100)) : 0;
    const label = _poolLabel(poolId);
    return `
      <div class="wallet-balance-card">
        <div class="wallet-balance-main">
          <span class="wallet-balance-label">${_esc(label)} tokens</span>
          <span class="wallet-balance-num">${total.toLocaleString()}</span>
        </div>
        <div class="wallet-balance-bar">
          <div class="wallet-balance-fill" style="width:${pct}%"></div>
        </div>
        <div class="wallet-balance-breakdown">
          <span>${allowanceLeft.toLocaleString()} / ${allowance.toLocaleString()} allowance</span>
          <span>+ ${(p.purchased || 0).toLocaleString()} purchased</span>
        </div>
      </div>
    `;
  }

  /* ── Top-up card ──────────────────────────────────────────────── */
  function _topupVisibleForUser(t, addons) {
    if (t.pool === 'standard') return true;          // every Pro user sees standard top-ups
    if (t.pool === 'claude')   return addons.includes('claude');
    if (t.pool === 'premium')  return addons.includes('premium');
    return false;
  }

  function _renderTopUp(t) {
    // Route through Subscription.buyTopUp so client_reference_id +
    // prefilled_email get attached to the Stripe URL. A raw <a href>
    // would leave the webhook no way to map the purchase to a user
    // without an email-match fallback.
    return `
      <div class="wallet-package wallet-package--${t.pool}">
        ${t.badge ? `<span class="wallet-package-badge">${_esc(t.badge)}</span>` : ''}
        <span class="wallet-package-name">${_esc(t.name)}</span>
        <span class="wallet-package-tokens">${t.tokens.toLocaleString()}</span>
        <span class="wallet-package-tokens-label">${_esc(_poolLabel(t.pool))} tokens</span>
        <span class="wallet-package-price">${_esc(t.price)}</span>
        <p class="wallet-package-desc">${_esc(t.desc)}</p>
        <button type="button" class="btn btn-sm btn-primary wallet-buy-btn" data-topup-id="${Utils.escAttr(t.id)}">Buy</button>
      </div>
    `;
  }

  /* ── Events ───────────────────────────────────────────────────── */
  function _bindEvents(el) {
    // Each billing button opens a Stripe checkout/portal (a new tab or a full
    // navigation). A fast double-click would fire two — two checkout tabs, a
    // double-charge risk. Disable the clicked button for the action plus a short
    // grace beat so one intent maps to one checkout.
    const _guard = (btn, fn) => {
      if (btn.disabled) return;
      btn.disabled = true;
      Promise.resolve(fn()).catch(() => {}).finally(() => setTimeout(() => { btn.disabled = false; }, 1200));
    };

    el.querySelectorAll('button[data-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if (!action) return;
        _guard(btn, () => {
          if (action === 'subscribe-pro' && Subscription?.subscribe) {
            return Subscription.subscribe('pro');
          } else if ((action === 'cancel-pro' || action === 'fix-billing') && Subscription?.openBillingPortal) {
            return Subscription.openBillingPortal('pro');
          } else if (action === 'cancel-claude' && Subscription?.openBillingPortal) {
            return Subscription.openBillingPortal('claude');
          } else if (action === 'cancel-premium' && Subscription?.openBillingPortal) {
            return Subscription.openBillingPortal('premium');
          } else if (action.startsWith('add-') && Subscription?.setAddon) {
            return Subscription.setAddon(action.slice(4), true);
          }
        });
      });
    });

    el.querySelectorAll('button[data-topup-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.topupId;
        if (id && Subscription?.buyTopUp) _guard(btn, () => Subscription.buyTopUp(id));
      });
    });
  }

  /* ── Load Transactions from DB ──────────────────────────────── */
  async function _loadTransactions() {
    const container = document.getElementById('wallet-transactions');
    if (!container) return;

    try {
      if (typeof SB === 'undefined' || !SB.client) {
        container.innerHTML = '<p class="text-muted" style="font-size:.75rem">Sign in to view transaction history.</p>';
        return;
      }

      const { data, error } = await SB.client
        .from('token_transactions')
        .select('type, pool, amount, balance_after, model, metadata, created_at')
        .order('created_at', { ascending: false })
        .limit(20);

      if (error || !data || data.length === 0) {
        container.innerHTML = '<p class="text-muted" style="font-size:.75rem">No transactions yet. Start using your agents!</p>';
        return;
      }

      container.innerHTML = `
        <div class="wallet-tx-list">
          ${data.map(tx => {
            // The ledger writer uses these types:
            //   'topup'            — one-time pool credit (Stripe payment link)
            //   'subscription_grant'  — monthly subscription grant
            //   'debit'            — per-model use by nice-ai OR voice clip by nice-tts
            // Voice debits are tagged with `metadata.source = 'nice-tts'`
            // so they can be surfaced separately from LLM debits — needed
            // for multiplier verification (compare TTS rows to ElevenLabs
            // dashboard credits and recalibrate MODEL_MULTIPLIERS).
            const isCredit = tx.type !== 'debit';
            const isTts = tx.type === 'debit' && tx.metadata?.source === 'nice-tts';
            const icon = isTts ? 'mic'
              : tx.type === 'topup' ? 'credit-card'
              : tx.type === 'subscription_grant' ? 'gift'
              : 'bot';
            const poolName = _poolLabel(tx.pool);
            const label = isTts ? `Voice (${tx.model || 'tts'})`
              : tx.type === 'topup' ? `Top-up (${poolName})`
              : tx.type === 'subscription_grant' ? `${poolName} allowance`
              : tx.model ? `${tx.model}` : 'Agent usage';
            const date = new Date(tx.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
            const display = isCredit ? '+' + tx.amount.toLocaleString() : '-' + tx.amount.toLocaleString();
            return `
              <div class="wallet-tx-row">
                <span class="wallet-tx-icon"><svg class="icon" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><use href="#icon-${icon}"/></svg></span>
                <div class="wallet-tx-info">
                  <span class="wallet-tx-label">${_esc(label)}</span>
                  <span class="wallet-tx-date">${date} · ${_esc(poolName)}</span>
                </div>
                <span class="wallet-tx-amount ${isCredit ? 'tx-credit' : 'tx-debit'}">${display}</span>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } catch {
      container.innerHTML = '<p class="text-muted" style="font-size:.75rem">Could not load transactions.</p>';
    }
  }

  return { title, render };
})();
