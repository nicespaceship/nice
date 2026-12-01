/* ═══════════════════════════════════════════════════════════════════
   NICE — Main Orchestrator
   Initializes all modules, registers routes, manages app lifecycle.
═══════════════════════════════════════════════════════════════════ */

/* ─────────────────────────────────────────────────────────────────
   MODULE: Theme Engine (reused from main site)
───────────────────────────────────────────────────────────────── */
const Theme = (() => {
  // BUILTIN derived from THEMES — no separate list to maintain
  let BUILTIN; // set after THEMES definition

  // Local key constants — Theme loads before Utils, so can't use Utils.KEYS
  const _K_THEME = 'ns-theme';
  const _K_FONT  = 'ns-font';

  // CSS var keys to clear when switching themes
  const VAR_KEYS =['--bg','--bg2','--bg-alt','--surface','--surface2','--border','--border-hi','--accent','--accent2','--text','--fg','--text-muted','--text-dim','--glow','--glow-hi','--panel-bg','--panel-border','--nav-bg','--nav-bg-dk','--nav-text','--nav-text-muted','--nav-text-dim','--nav-border','--nav-surface','--nav-surface2','--font-h','--font-d','--font-b','--font-m','--radius','--scan','--border-width','--hero-grad','--bg-pattern'];

  // All available themes — directly accessible from HUD dock and GUI editor
  const THEMES = [
    // NICE — the default theme. Monochrome: black, white and grays only;
    // color appears only as indicator dots (--dot-* in theme.css). --accent
    // is ink, so CTAs, active nav and selection read black on white.
    // `reactor:false` keeps the centerpiece reactor off (CoreReactor never
    // shows it while a reactor-less theme is active).
    { id:'nice', name:'NICE', persona:{ name:'NICE' }, chips:['Set up a project for my business','Recommend agents for marketing','What can NICE do for me?'], builtin:true, accent:'#0a0a0a', preview:['#ffffff','#0a0a0a','#a3a3a3'],
      data:{ colors:{ '--bg':'#ffffff','--bg2':'#fafafa','--bg-alt':'#fafafa','--surface':'#ffffff','--surface2':'#f5f5f5','--border':'transparent','--border-hi':'#d4d4d4','--accent':'#0a0a0a','--accent2':'#262626','--text':'#0a0a0a','--fg':'#0a0a0a','--text-muted':'#525252','--text-dim':'#a3a3a3','--glow':'none','--glow-hi':'none','--panel-bg':'rgba(255,255,255,0.92)','--panel-border':'transparent' }, fonts:{ '--font-h':"'Inter', sans-serif", '--font-b':"'Inter', sans-serif" }, radius:'10px' },
      reactor:false,
      // Voice — default voice every new user hears. Refined mid-baritone,
      // calm and articulate. Resolves to ELEVENLABS_NICE_VOICE_ID server-side.
      voice:{ provider:'elevenlabs', voice:'nice', speed:1.0, model:'eleven_turbo_v2_5', label:'NICE',
        settings:{ stability:0.7, similarity_boost:0.9, style:0, use_speaker_boost:true } },
    },
    // Dark variant of NICE. Same persona, same voice, same monochrome rule:
    // surfaces flip to near-black and ink flips to near-white. Pairs with the
    // moon/sun toggle in the HUD dock — `Theme.toggleDarkLight` swaps
    // nice ↔ nice-dark, same pattern as office ↔ office-dark. builtin:false
    // keeps it out of the main dock row.
    { id:'nice-dark', name:'NICE', persona:{ name:'NICE' }, chips:['Set up a project for my business','Recommend agents for marketing','What can NICE do for me?'], builtin:false, accent:'#fafafa', preview:['#0a0a0a','#fafafa','#737373'],
      data:{ colors:{ '--bg':'#0a0a0a','--bg2':'#141414','--bg-alt':'#141414','--surface':'#141414','--surface2':'#1f1f1f','--border':'rgba(255,255,255,0.08)','--border-hi':'#404040','--accent':'#fafafa','--accent2':'#e5e5e5','--text':'#fafafa','--fg':'#fafafa','--text-muted':'#a3a3a3','--text-dim':'#737373','--glow':'none','--glow-hi':'none','--panel-bg':'rgba(20,20,20,0.92)','--panel-border':'rgba(255,255,255,0.08)','--nav-bg':'rgba(10,10,10,0.92)' }, fonts:{ '--font-h':"'Inter', sans-serif", '--font-b':"'Inter', sans-serif" }, radius:'10px' },
      reactor:false,
      voice:{ provider:'elevenlabs', voice:'nice', speed:1.0, model:'eleven_turbo_v2_5', label:'NICE',
        settings:{ stability:0.7, similarity_boost:0.9, style:0, use_speaker_boost:true } },
    },
    { id:'hal-9000', name:'HAL-9000', persona:{ name:'HAL', callsign:'Dave' }, chips:['Run a full system diagnostic',"What's our mission status?",'Open the pod bay doors'], builtin:true, accent:'#ef4444', preview:['#000000','#ef4444','#8a8a90'],
      data:{ colors:{ '--bg':'#000000','--bg2':'#0a0a0a','--bg-alt':'#121212','--surface':'#121212','--surface2':'#1a1a1a','--border':'#2a2a2a','--border-hi':'#8a8a90','--accent':'#ef4444','--accent2':'#b0b0b6','--text':'#f5f5f5','--text-muted':'#8a8a90','--text-dim':'#555555','--glow':'0 0 12px rgba(239,68,68,0.25)','--panel-bg':'#121212','--panel-border':'#2a2a2a' }, fonts:{ '--font-h':"'Inter', sans-serif", '--font-b':"'Inter', sans-serif" }, radius:'4px' },
      copy:{
        placeholders:{
          'Ask NICE\u2026': 'Ask HAL\u2026',
          'Ask NICE...': 'Ask HAL...',
        },
      },
      // HAL's camera eye — chrome bezel + red lens + lens flare. Rendered
      // on every view CoreReactor opts into (Home / Bridge / Spaceship-
      // detail), not just the Schematic's `.sch-core-hit-overlay`.
      reactor:{ html:() => HalCore.html() },
      voice:{ provider:'elevenlabs', voice:'hal', speed:1.0, model:'eleven_turbo_v2_5', label:'HAL 9000',
        // Slower than Majel, eerier consistency. Resolves to
        // ELEVENLABS_HAL_VOICE_ID server-side.
        settings:{ stability:0.9, similarity_boost:0.85, style:0, use_speaker_boost:true } } },
    { id:'grid', name:'The Grid', persona:{ name:'End of Line', callsign:'User' }, chips:['Initialize a new program cycle','Locate the user','Show me the Grid'], builtin:true, accent:'#18a0fb', preview:['#02090f','#18a0fb','#0a6bc4'],
      data:{ colors:{ '--bg':'#02090f','--bg2':'#041220','--surface':'rgba(24,120,220,0.05)','--surface2':'rgba(24,120,220,0.09)','--border':'rgba(24,160,251,0.25)','--border-hi':'rgba(24,160,251,0.6)','--accent':'#18a0fb','--accent2':'#0a6bc4','--text':'#c0d8f0','--text-muted':'rgba(24,160,251,0.55)','--glow':'0 0 16px rgba(24,160,251,0.22)','--panel-bg':'rgba(2,9,15,0.95)' }, fonts:{ '--font-h':"'Orbitron', sans-serif", '--font-b':"'Inter', sans-serif" }, radius:'2px' },
      reactor:{ html:() => DefaultCore.html() },
      voice:{ provider:'elevenlabs', voice:'grid', speed:1.0, model:'eleven_turbo_v2_5', label:'End of Line',
        // ElevenLabs Voice Design — Grid system PA (CLU/End of Line vibe).
        // Resolves to ELEVENLABS_GRID_VOICE_ID server-side. Stability tight
        // for PA-uniformity; faint style for synthetic edge.
        settings:{ stability:0.85, similarity_boost:0.85, style:0.1, use_speaker_boost:true } } },
    { id:'matrix', name:'The Matrix', persona:{ name:'Morpheus', callsign:'Neo' }, chips:['Show me the truth',"What do you know that I don't?",'Free my mind'], builtin:true, accent:'#00ff41', preview:['#000800','#00ff41','#00aa2a'],
      data:{ colors:{ '--bg':'#000800','--bg2':'#000c00','--surface':'rgba(0,255,65,0.04)','--surface2':'rgba(0,255,65,0.08)','--border':'rgba(0,255,65,0.2)','--border-hi':'rgba(0,255,65,0.5)','--accent':'#00ff41','--accent2':'#00aa2a','--text':'#00ff41','--text-muted':'rgba(0,255,65,0.5)','--glow':'0 0 12px rgba(0,255,65,0.3)','--panel-bg':'rgba(0,6,0,0.97)' }, fonts:{ '--font-h':"'Fira Code', monospace", '--font-b':"'Fira Code', monospace" }, radius:'0px' },
      reactor:{ html:() => DefaultCore.html() },
      voice:{ provider:'elevenlabs', voice:'morpheus', speed:1.0, model:'eleven_turbo_v2_5', label:'Morpheus',
        // Fishburne-style mentor baritone. Resolves to
        // ELEVENLABS_MORPHEUS_VOICE_ID server-side. Style 0.1 unlocks the
        // prophetic emphasis without tipping into theatrical.
        settings:{ stability:0.75, similarity_boost:0.9, style:0.1, use_speaker_boost:true },
        intro:'Welcome, Neo.' } },
    { id:'lcars', name:'LCARS', persona:{ name:'Computer', callsign:'Captain' }, chips:['Run a level-1 diagnostic','Plot a course to the nearest objective','Locate the captain'], builtin:true, accent:'#ff9966', preview:['#000000','#ff9966','#cc99ff'],
      data:{ colors:{ '--bg':'#000000','--bg2':'#000000','--surface':'rgba(255,153,102,0.06)','--surface2':'rgba(204,153,255,0.06)','--border':'#cc7744','--border-hi':'#ff9966','--accent':'#ff9966','--accent2':'#cc99ff','--text':'#ff9966','--text-muted':'#cc99ff','--glow':'none','--panel-bg':'#000000' }, fonts:{ '--font-h':"'Antonio', sans-serif", '--font-b':"'Antonio', sans-serif" }, radius:'24px' },
      reactor:{ html:() => DefaultCore.html() },
      voice:{ provider:'elevenlabs', voice:'computer', speed:1.0, model:'eleven_turbo_v2_5', label:'Computer',
        // Majel Barrett Roddenberry library voice — defaults locked, so tuning
        // is sent per-request via voice_settings (forwarded by CoreVoice).
        // High stability for the iconic monotone evenness — Computer should
        // sound like a computer.
        settings:{ stability:0.85, similarity_boost:0.85, style:0, use_speaker_boost:true } } },
    { id:'jarvis', name:'J.A.R.V.I.S.', persona:{ name:'JARVIS', callsign:'Sir' }, chips:['Status report, please','Bring up the schematics',"What's on the agenda, sir?"], builtin:true, accent:'#00e5ff', preview:['#070d1a','#00e5ff','#18ffff'],
      data:{ colors:{ '--bg':'#070d1a','--bg2':'#0c1829','--surface':'rgba(0,229,255,0.04)','--surface2':'rgba(0,229,255,0.08)','--border':'rgba(0,229,255,0.18)','--border-hi':'rgba(0,229,255,0.5)','--accent':'#00e5ff','--accent2':'#18ffff','--text':'#b2ebf2','--text-muted':'rgba(0,229,255,0.55)','--glow':'0 0 16px rgba(0,229,255,0.2)','--panel-bg':'rgba(7,13,26,0.95)' }, fonts:{ '--font-h':"'Exo 2', sans-serif", '--font-b':"'Inter', sans-serif" }, radius:'3px' },
      // Personality bundle. `labels` and `placeholders` feed Theme.rewrite
      // + the in-DOM swap.
      // Keys must be full sentences — short fragments would catch chat
      // content. Per the #99 rule, nav/tab/sidebar labels stay constant.
      copy:{
        labels:{
          // Empty states
          'No agents deployed yet. Browse below.': 'No protocols engaged, sir. Browse below.',
          'No spaceships deployed yet. Browse below.': 'No systems engaged, sir. Browse below.',
          'No agents deployed yet.': 'No protocols engaged, sir.',
          'No spaceships deployed.': 'No systems engaged, sir.',
          'No agents yet.': 'No protocols active, sir.',
          'No missions yet.': 'No directives active, sir.',
          'No missions assigned yet.': 'No directives assigned, sir.',
          'No agents found': 'No protocols match, sir',
          'No results found': 'No results, sir',
          'No results': 'Nothing to report, sir',
          'Deploy a ship to start one.': 'Awaiting ship deployment, sir.',
          'No eligible blueprints': 'Nothing eligible, sir',
          'Try adjusting your filters or search terms.': 'Might I suggest adjusting your filters, sir.',
          'No Blueprints Found': 'Nothing in the archive, sir',
          'Standing by.': 'Standing by, sir.',
          // Toast titles. Values must be UNIQUE — `_reverseMap` uses
          // `Object.fromEntries` which silently collapses duplicate values,
          // corrupting the revert pass when JARVIS deactivates.
          'Installed': 'Protocol installed, sir.',
          'Activated!': 'Protocol engaged, sir.',
          'Published!': 'Protocol filed, sir.',
          'Rated!': 'Rating logged, sir.',
          'Copied to clipboard': 'Logged to clipboard, sir.',
        },
        placeholders:{
          'Ask NICE\u2026': 'Ask J.A.R.V.I.S.\u2026',
          'Ask NICE...': 'Ask J.A.R.V.I.S....',
        },
      },
      // Reactor — arc reactor + HUD ring stack. CoreReactor reads this and
      // mounts the markup centered on the viewport on every JARVIS view.
      reactor:{ html:() => JarvisHUD.hud() + JarvisHUD.arcReactor() },
      // Voice — CoreVoice forwards { provider, voice, speed, voice_settings }
      // to the `nice-tts` edge function. `label` is shown on the mute toggle.
      // `settings` (optional) tunes the voice per-request — needed for library
      // voices whose saved defaults are locked.
      // `intro` is the one-line greeting played on arrival at this theme
      // (CoreVoice.maybePlayThemeIntro). Plays when the theme just changed
      // from something else to this one; silent while dwelling. Cost is
      // ~1 standard token per arrival for Pro users, $0 for free (gated
      // by tier-aware mute). Pattern proven on JARVIS — themes with a
      // distinctive voiced persona opt in by adding `intro` here.
      voice:{ provider:'elevenlabs', voice:'jarvis', speed:1.0, model:'eleven_turbo_v2_5', label:'J.A.R.V.I.S.',
        intro:'All systems online, sir. Standing by.' } },
    { id:'cyberpunk', name:'Cyberpunk', persona:{ name:'Delamain', callsign:'V' }, chips:['Where are we going tonight?','Status of the fleet','Brief me on the city'], builtin:true, accent:'#ff2d6f', preview:['#0a0a0f','#ff2d6f','#00fff5'],
      data:{ colors:{ '--bg':'#0a0a0f','--bg2':'#12121a','--surface':'#1a1a2e','--surface2':'#222240','--border':'#2a2a4a','--border-hi':'#ff2d6f','--accent':'#ff2d6f','--accent2':'#00fff5','--text':'#e0e0ff','--text-muted':'#7a7a9e','--glow':'0 0 15px rgba(255,45,111,0.3)','--glow-hi':'0 0 25px rgba(0,255,245,0.4)','--panel-bg':'rgba(10,10,15,0.97)' }, fonts:{ '--font-h':"'Orbitron', sans-serif", '--font-b':"'Fira Code', monospace" }, radius:'2px' },
      reactor:{ html:() => DefaultCore.html() },
      voice:{ provider:'elevenlabs', voice:'delamain', speed:1.0, model:'eleven_v3', label:'Delamain',
        // Cyberpunk 2077 AI taxi-dispatch — calm British butler-AI vibe.
        // Resolves to ELEVENLABS_DELAMAIN_VOICE_ID server-side. Slightly
        // tighter than Morpheus for corporate-AI consistency.
        settings:{ stability:0.8, similarity_boost:0.9, style:0.05, use_speaker_boost:true },
        intro:'Welcome to Night City.' } },
    { id:'rx-78-2', name:'RX-78-2', persona:{ name:'Operator', callsign:'Pilot' }, chips:['Pilot, system status','Mobile suit launch sequence','Initiate combat protocols'], builtin:true, accent:'#2b4e8c', preview:['#12131a','#2b4e8c','#c0392b'],
      data:{ colors:{ '--bg':'#12131a','--bg2':'#191b24','--surface':'#1e2030','--surface2':'#252838','--border':'#3a3f55','--border-hi':'#2b4e8c','--accent':'#2b4e8c','--accent2':'#c0392b','--text':'#e0e0e8','--text-muted':'#7a7e94','--glow':'0 0 12px rgba(43,78,140,0.25)','--glow-hi':'0 0 20px rgba(192,57,43,0.3)','--panel-bg':'rgba(18,19,26,0.97)' }, fonts:{ '--font-h':"'Rajdhani', sans-serif", '--font-b':"'Rajdhani', sans-serif" }, radius:'2px' },
      reactor:{ html:() => DefaultCore.html() },
      voice:{ provider:'elevenlabs', voice:'operator', speed:1.0, model:'eleven_turbo_v2_5', label:'Operator',
        // Anime-style female mobile suit operator with Japanese-English accent.
        // Resolves to ELEVENLABS_OPERATOR_VOICE_ID server-side. Style 0.15
        // lets the anime cadence + accent shifts come through.
        settings:{ stability:0.7, similarity_boost:0.85, style:0.15, use_speaker_boost:true } } },
    { id:'16bit', name:'16-BIT', persona:{ name:'Announcer', callsign:'Player One' }, chips:['Insert coin to continue','Player One ready','Show me the high score'], builtin:true, accent:'#e2b714', preview:['#1a1a2e','#e2b714','#2980b9'],
      data:{ colors:{ '--bg':'#1a1a2e','--bg2':'#16213e','--surface':'#1f2b47','--surface2':'#253352','--border':'#2e4068','--border-hi':'#e2b714','--accent':'#e2b714','--accent2':'#2980b9','--text':'#e8e0d0','--text-muted':'#8a8070','--glow':'0 0 0 1px #e2b714','--glow-hi':'0 0 0 2px #2980b9','--panel-bg':'rgba(22,33,62,0.97)' }, fonts:{ '--font-h':"'Press Start 2P', cursive", '--font-b':"'Press Start 2P', cursive" }, radius:'0px' },
      reactor:{ html:() => DefaultCore.html() },
      voice:{ provider:'elevenlabs', voice:'announcer', speed:1.0, model:'eleven_v3', label:'Announcer',
        // Classic 1990s arcade-cabinet announcer — Mortal Kombat / Street
        // Fighter / NBA Jam vibe. Resolves to ELEVENLABS_ANNOUNCER_VOICE_ID
        // server-side. Low stability + high style for full arcade drama —
        // this is the persona where character IS the value.
        settings:{ stability:0.55, similarity_boost:0.85, style:0.3, use_speaker_boost:true },
        intro:'Player One — ready!' } },
    { id:'office', name:'The Office', persona:{ name:'Dwight', callsign:'Captain' }, chips:['Run a security audit','Schedule the beet inventory','Identify all unauthorized personnel'], builtin:true, accent:'#0F52BA', preview:['#f0f0f2','#0F52BA','#3b7dd8'],
      data:{ colors:{ '--bg':'#e8e8ec','--bg2':'#dcdce0','--bg-alt':'#f0f0f2','--surface':'rgba(0,0,0,0.02)','--surface2':'#f5f5f7','--border':'#d4d4d8','--border-hi':'#0F52BA','--accent':'#0F52BA','--accent2':'#3b7dd8','--text':'#18181b','--text-muted':'#52525b','--text-dim':'#a1a1aa','--glow':'0 0 0 1px rgba(15,82,186,0.08)','--glow-hi':'0 0 12px rgba(15,82,186,0.12)','--panel-bg':'#ffffff','--panel-border':'#d4d4d8','--nav-bg':'#7285A5','--nav-bg-dk':'#0E4C92','--nav-bg-hover':'#0a3d78','--nav-text':'#ffffff','--nav-text-muted':'rgba(255,255,255,0.85)','--nav-text-dim':'rgba(255,255,255,0.6)','--nav-border':'rgba(255,255,255,0.15)','--nav-surface':'rgba(255,255,255,0.1)','--nav-surface2':'rgba(255,255,255,0.15)' }, fonts:{ '--font-h':"'Inter', sans-serif", '--font-b':"'Inter', sans-serif" }, radius:'10px' },
      reactor:{ html:() => DefaultCore.html() },
      voice:{ provider:'elevenlabs', voice:'dwight', speed:1.0, model:'eleven_v3', label:'Dwight',
        // Dwight K. Schrute — declarative, emphatic, ASSISTANT TO the regional
        // manager. Resolves to ELEVENLABS_DWIGHT_VOICE_ID server-side. Low
        // stability + style 0.2 amplify the stressed-emphasis delivery.
        settings:{ stability:0.55, similarity_boost:0.9, style:0.2, use_speaker_boost:true },
        intro:'Identify yourself.' } },
    { id:'office-dark', name:'The Office', persona:{ name:'Dwight', callsign:'Captain' }, chips:['Loyalty test all subordinates','Initiate Schrute Farms protocol','Identify all weaknesses'], builtin:false, accent:'#a5b4fc', preview:['#09090b','#a5b4fc','#e0e7ff'],
      data:{ colors:{ '--bg':'#09090b','--bg2':'#18181b','--bg-alt':'#18181b','--surface':'rgba(255,255,255,0.03)','--surface2':'#27272a','--border':'#3f3f46','--border-hi':'#71717a','--accent':'#e0e7ff','--accent2':'#a5b4fc','--text':'#fafafa','--text-muted':'#a1a1aa','--text-dim':'#3f3f46','--glow':'0 0 0 1px rgba(224,231,255,0.06)','--glow-hi':'0 0 12px rgba(224,231,255,0.08)','--panel-bg':'rgba(24,24,27,0.75)','--panel-border':'#3f3f46','--nav-bg':'#111114','--nav-bg-dk':'#3730a3','--nav-bg-hover':'#312e81','--nav-text':'#ffffff','--nav-text-muted':'rgba(255,255,255,0.85)','--nav-text-dim':'rgba(255,255,255,0.6)','--nav-border':'rgba(255,255,255,0.12)','--nav-surface':'rgba(255,255,255,0.06)','--nav-surface2':'rgba(255,255,255,0.1)' }, fonts:{ '--font-h':"'Inter', sans-serif", '--font-b':"'Inter', sans-serif" }, radius:'10px' },
      reactor:{ html:() => DefaultCore.html() },
      voice:{ provider:'elevenlabs', voice:'dwight', speed:1.0, model:'eleven_v3', label:'Dwight',
        // Drill-sergeant Dwight — slightly tighter than regular Office for the
        // controlled-authoritarian read, less style for cold edge over warmth.
        settings:{ stability:0.65, similarity_boost:0.9, style:0.15, use_speaker_boost:true },
        intro:'Identify yourself.' } },
  ];

  BUILTIN = THEMES.filter(t => t.builtin).map(t => t.id);

  function set(name) {
    // ── FORCED RESET: kill all theme assets before applying new theme ──
    // 1. Clear all CSS custom properties
    VAR_KEYS.forEach(k => document.documentElement.style.removeProperty(k));
    // 2. Remove data-theme attribute
    document.documentElement.removeAttribute('data-theme');
    // 3. Turn off all canvas/animated assets
    MatrixRain.toggle(false);
    if (typeof StarField16 !== 'undefined') StarField16.toggle(false);
    if (typeof GundamField !== 'undefined') GundamField.toggle(false);
    // 4. Hide dedicated theme elements (CSS-driven ones reset via data-theme removal)
    const tronGrid = document.getElementById('tron-grid');
    if (tronGrid) tronGrid.style.display = 'none';
    const tronCity = document.getElementById('tron-city');
    if (tronCity) tronCity.style.display = 'none';
    const tronCycles = document.getElementById('tron-cycles');
    if (tronCycles) tronCycles.style.display = 'none';

    const t = THEMES.find(t => t.id === name);

    // ── Apply new theme ──
    if (BUILTIN.includes(name)) {
      document.documentElement.setAttribute('data-theme', name);
      localStorage.setItem(_K_THEME, name);
      // Apply inline color vars for themes not defined in theme.css
      if (t && t.data) {
        const td = t.data;
        if (td.colors) Object.entries(td.colors).forEach(([k,v]) => document.documentElement.style.setProperty(k, v));
        if (td.fonts) {
          document.documentElement.style.setProperty('--font-h', td.fonts['--font-h']);
          document.documentElement.style.setProperty('--font-d', td.fonts['--font-h']);
          document.documentElement.style.setProperty('--font-b', td.fonts['--font-b']);
        }
        if (td.radius) document.documentElement.style.setProperty('--radius', td.radius);
      }
      // Activate theme-specific assets
      MatrixRain.toggle(name === 'matrix');
      if (typeof StarField16 !== 'undefined') StarField16.toggle(name === '16bit');
      if (typeof GundamField !== 'undefined') GundamField.toggle(name === 'rx-78-2');
      // Tron elements are CSS-driven via [data-theme="grid"] — reset inline hide
      if (name === 'grid') {
        if (tronGrid) tronGrid.style.removeProperty('display');
        if (tronCity) tronCity.style.removeProperty('display');
        if (tronCycles) tronCycles.style.removeProperty('display');
      }
    } else {
      // Non-built-in: look up in THEMES by id (custom themes)
      if (!t) return;
      // Set data-theme so theme-aware modules (CoreVoice, CoreReactor,
      // command-palette, prompt-panel's theme MutationObserver) can identify
      // the active theme. Non-builtin themes still apply via inline custom
      // properties below — no CSS rule keys on [data-theme="office-dark"].
      document.documentElement.setAttribute('data-theme', name);
      const td = t.data;
      if (td.colors) Object.entries(td.colors).forEach(([k,v]) => document.documentElement.style.setProperty(k, v));
      if (td.fonts) {
        document.documentElement.style.setProperty('--font-h', td.fonts['--font-h']);
        document.documentElement.style.setProperty('--font-d', td.fonts['--font-h']);
        document.documentElement.style.setProperty('--font-b', td.fonts['--font-b']);
      }
      if (td.radius) document.documentElement.style.setProperty('--radius', td.radius);
      localStorage.setItem(_K_THEME, name);
    }

    // Highlight active dock button
    document.querySelectorAll('.db').forEach(b => b.classList.remove('active'));
    document.querySelector(`.db[data-theme-id="${name}"]`)?.classList.add('active');

    // Update active theme name labels — HUD panel + mobile top bar.
    const themeLabel = (t ? t.name : name).toUpperCase();
    const nameEl = document.getElementById('active-theme-name');
    if (nameEl) nameEl.textContent = themeLabel;
    const mobileLabel = document.getElementById('mobile-bar-theme');
    if (mobileLabel) mobileLabel.textContent = themeLabel;

    // Update theme-color meta for PWA
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      meta.setAttribute('content', bg || '#ffffff');
    }

    // Theme-specific personality (body copy / toasts / placeholders)
    // — tab, button, sidebar, and brand labels stay constant across themes
    // for docs and onboarding consistency. Reads `copy.labels` and
    // `copy.placeholders` off the active theme entry; no-op for themes
    // without a personality bundle.
    _applyThemeLabels(name);
    // Noun SSOT — refresh static `data-term` elements (sidebar labels,
    // etc.) so the active theme's vocabulary wins. Dynamic views pick up
    // the change on the Router.refresh() below. Anything outside the view
    // tree (guest banner, etc.) listens for `nice:theme-change`.
    if (typeof Terminology !== 'undefined' && Terminology.applyDOM) Terminology.applyDOM();
    document.dispatchEvent(new CustomEvent('nice:theme-change', { detail: { theme: name } }));
    // Repaint the centerpiece reactor with the new theme's markup. Themes
    // without a reactor (`reactor:false`, e.g. NICE) clear it and hide it,
    // and the next theme with one shows it again (CoreReactor handles all).
    if (typeof CoreReactor !== 'undefined' && CoreReactor.paint) CoreReactor.paint();
    // Stop any in-flight TTS so the prior theme's voice doesn't keep talking
    // after the user swaps. Speech for the new theme will start fresh on the
    // next reply.
    if (typeof CoreVoice !== 'undefined' && CoreVoice.stop) CoreVoice.stop();
    // Play the new theme's voiced intro greeting (if any), once per tab-
    // session per theme. No-op when muted, no intro defined, or already
    // greeted this session. JARVIS is the only theme with one today —
    // experiment to see whether voiced UI moments land before generalising.
    if (typeof CoreVoice !== 'undefined' && CoreVoice.maybePlayThemeIntro) CoreVoice.maybePlayThemeIntro();
    _updateDarkLightIcon();

    // Re-render the current view so any theme-specific DOM (Schematic's arc
    // reactor, JARVIS HUD rings, etc.) gets rebuilt against the new theme
    // instead of carrying stale markup from the previous one.
    if (typeof Router !== 'undefined' && Router.refresh) Router.refresh();
  }

  // Theme personality layer. Each theme entry can declare:
  //   copy: { labels: {...}, placeholders: {...} }
  // `labels` swap text content in body copy, toasts, and headers via the
  // selectors in _swapTextInDOM. `placeholders` swap input/textarea
  // placeholder attributes. Only body copy / toast titles / placeholders
  // swap — nav tabs, sub-tabs, sidebar links, and button labels stay
  // constant across themes (per the #99 rule) so docs and onboarding stay
  // consistent. Keys must be full sentences unlikely to appear in other
  // contexts, to avoid cross-context matches.
  let _activeLabelTheme = null;     // theme id whose labels are currently in DOM
  let _labelObserver = null;
  function _themeLabels(themeId) {
    const t = THEMES.find(x => x.id === themeId);
    return (t && t.copy && t.copy.labels) || null;
  }
  function _themePlaceholders(themeId) {
    const t = THEMES.find(x => x.id === themeId);
    return (t && t.copy && t.copy.placeholders) || null;
  }
  function _reverseMap(m) {
    return m ? Object.fromEntries(Object.entries(m).map(([k,v]) => [v,k])) : null;
  }

  function _applyThemeLabels(themeId) {
    if (themeId === _activeLabelTheme) return;
    // Revert the previously active theme's swap (if any) before applying
    // the new one — otherwise prior text stays JARVISified after a swap.
    if (_activeLabelTheme) {
      const prev = _themeLabels(_activeLabelTheme);
      const prevPh = _themePlaceholders(_activeLabelTheme);
      if (prev) _swapTextInDOM(_reverseMap(prev));
      if (prevPh) _swapPlaceholders(_reverseMap(prevPh));
    }
    _activeLabelTheme = themeId;
    const next = _themeLabels(themeId);
    const nextPh = _themePlaceholders(themeId);
    if (next) _swapTextInDOM(next);
    if (nextPh) _swapPlaceholders(nextPh);
    // Observer keeps swapping new DOM as views render. Run it whenever
    // the active theme has labels OR placeholders — the prompt panel
    // mounts after `init()`, so a placeholder-only theme (e.g. HAL)
    // otherwise misses the input on first load.
    const needsObserver = !!next || !!nextPh;
    if (needsObserver && !_labelObserver) {
      _labelObserver = new MutationObserver(() => {
        const labels = _activeLabelTheme && _themeLabels(_activeLabelTheme);
        const ph = _activeLabelTheme && _themePlaceholders(_activeLabelTheme);
        if (labels) _swapTextInDOM(labels);
        if (ph) _swapPlaceholders(ph);
      });
      const main = document.querySelector('main') || document.querySelector('.app-main') || document.body;
      _labelObserver.observe(main, { childList: true, subtree: true, characterData: true });
    } else if (!needsObserver && _labelObserver) {
      _labelObserver.disconnect();
      _labelObserver = null;
    }
  }

  function _swapPlaceholders(map) {
    document.querySelectorAll('input[placeholder], textarea[placeholder]').forEach(el => {
      const ph = el.getAttribute('placeholder');
      if (map[ph]) el.setAttribute('placeholder', map[ph]);
    });
  }

  function _swapTextInDOM(map) {
    // Sort keys longest-first to prevent partial matches (e.g. "Spaceships" before "Spaceship")
    const keys = Object.keys(map).sort((a, b) => b.length - a.length);
    // Tabs
    document.querySelectorAll('.bp-type-tab, .side-link span, .bp-sub-tab').forEach(el => {
      for (const k of keys) {
        if (el.textContent.trim() === k || el.textContent.trim().startsWith(k + ' ')) {
          el.childNodes.forEach(n => { if (n.nodeType === 3 && n.textContent.trim()) n.textContent = n.textContent.replace(k, map[k]); });
        }
      }
    });
    // Sidebar link text (direct text nodes)
    document.querySelectorAll('.side-link').forEach(el => {
      const nodes = [];
      el.childNodes.forEach(n => { if (n.nodeType === 3) nodes.push(n); });
      el.querySelectorAll('span').forEach(s => { s.childNodes.forEach(n => { if (n.nodeType === 3) nodes.push(n); }); });
      for (const k of keys) {
        nodes.forEach(n => { if (n.textContent.includes(k)) n.textContent = n.textContent.replace(k, map[k]); });
      }
    });
    // Hero header text, buttons, labels, legends, toast content
    // (.notify-toast-title / .notify-toast-msg cover runtime notifications —
    // toasts are appended to body so the MutationObserver catches new ones.)
    //
    // Word-boundary guards stop short keys (e.g. "Log" → "Telemetry") from
    // matching inside larger words like "Logged". \b is added at either end
    // only when the key begins/ends with a word character — keys that start
    // or end with punctuation (e.g. "Browse below.") skip the boundary on
    // that side because \b requires a word-char-adjacent position.
    document.querySelectorAll('h2, h3, p, .wizard-title, .btn-primary, .btn-sm, .builder-sub, .builder-legend, .builder-hint, legend, label, .notify-toast-title, .notify-toast-msg, .sch-mini-chat-idle').forEach(el => {
      for (const k of keys) {
        const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pre  = /^\w/.test(k) ? '\\b' : '';
        const post = /\w$/.test(k) ? '\\b' : '';
        const re = new RegExp(pre + escaped + post, 'g');
        el.childNodes.forEach(n => { if (n.nodeType === 3 && n.textContent.includes(k)) n.textContent = n.textContent.replace(re, map[k]); });
      }
    });
    // Placeholder attributes — pull from the active theme's placeholders
    // map (no-op if the theme doesn't define one). Revert paths in
    // _applyThemeLabels handle the reverse-map case explicitly.
    const ph = _activeLabelTheme && _themePlaceholders(_activeLabelTheme);
    if (ph) _swapPlaceholders(ph);
  }

  function toggleDarkLight() {
    const current = localStorage.getItem(_K_THEME) || 'nice';
    if (current === 'office') set('office-dark');
    else if (current === 'office-dark') set('office');
    else if (current === 'nice') set('nice-dark');
    else if (current === 'nice-dark') set('nice');
    // No-op for all other themes — toggle is hidden
  }

  function _updateDarkLightIcon() {
    const btn = document.getElementById('btn-darklight');
    if (!btn) return;
    const current = localStorage.getItem(_K_THEME) || 'nice';
    const isOffice = current === 'office' || current === 'office-dark';
    const isCore = current === 'nice' || current === 'nice-dark';
    const showToggle = isOffice || isCore;
    btn.style.display = showToggle ? '' : 'none';
    if (showToggle) {
      const isLight = current === 'office' || current === 'nice';
      // NICE uses the marketing site's FontAwesome solid moon/sun (inlined as
      // #icon-*-fa); Office keeps the Feather-style outline icons.
      const iconSuffix = isCore ? '-fa' : '';
      const icon = (isLight ? '#icon-moon' : '#icon-sun') + iconSuffix;
      const svgAttrs = isCore
        ? 'fill="currentColor" stroke="none"'
        : 'fill="none" stroke="currentColor" stroke-width="1.5"';
      btn.innerHTML = `<svg class="icon icon-sm" ${svgAttrs}><use href="${icon}"/></svg>`;
    }
  }

  function renderDock(filterIds) {
    const container = document.getElementById('theme-dock-btns');
    if (!container) return;

    // Use saved selection or show all
    let dockIds = filterIds;
    if (!dockIds) {
      try { dockIds = JSON.parse(localStorage.getItem(Utils.KEYS.hudDockThemes)); } catch {}
    }
    const themes = (Array.isArray(dockIds) && dockIds.length)
      ? THEMES.filter(t => dockIds.includes(t.id))
      : THEMES.filter(t => BUILTIN.includes(t.id));

    container.innerHTML = themes.map(t => {
      const accent = t.accent || (t.preview && t.preview[1]) || '#888';
      const tn = t.name.toUpperCase();
      return `<button class="db" data-theme-id="${t.id}" data-tip="${tn}" style="background:${accent}" aria-label="${tn}" title="${tn}"></button>`;
    }).join('');
    // One delegated listener per container: the dock re-renders often.
    if (!container.dataset.bound) {
      container.dataset.bound = '1';
      container.addEventListener('click', (e) => {
        const b = e.target.closest('.db[data-theme-id]');
        if (b) Theme.set(b.dataset.themeId);
      });
    }

    // Highlight current
    const current = localStorage.getItem(_K_THEME) || 'nice';
    document.querySelectorAll('.db').forEach(b => b.classList.remove('active'));
    document.querySelector(`.db[data-theme-id="${current}"]`)?.classList.add('active');
  }

  function list() { return [...THEMES]; }

  function getTheme(id) { return THEMES.find(t => t.id === id) || null; }

  function init() {
    const saved = localStorage.getItem(_K_THEME) || 'nice';
    renderDock();
    set(saved);
    _updateDarkLightIcon();
    // Populate any `data-term` elements that rendered before set() ran.
    if (typeof Terminology !== 'undefined' && Terminology.applyDOM) Terminology.applyDOM();
  }

  function current() { return localStorage.getItem(_K_THEME) || 'nice'; }

  /**
   * Apply the active theme's personality label map to a string. Used by
   * callers that render dynamic text outside the DOM text-swap's reach —
   * notifications, in-place generated messages, etc. Pure function: no
   * DOM side effects. Returns the input unchanged if the active theme has
   * no `copy.labels` map.
   */
  function rewrite(text) {
    if (typeof text !== 'string' || !text) return text;
    const map = _activeLabelTheme && _themeLabels(_activeLabelTheme);
    if (!map) return text;
    // Longest-first so full-phrase keys win over single-word ones
    const keys = Object.keys(map).sort((a, b) => b.length - a.length);
    let out = text;
    for (const k of keys) {
      if (!out.includes(k)) continue;
      const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pre  = /^\w/.test(k) ? '\\b' : '';
      const post = /\w$/.test(k) ? '\\b' : '';
      out = out.replace(new RegExp(pre + escaped + post, 'g'), map[k]);
    }
    return out;
  }

  return { set, init, toggleDarkLight, renderDock, list, getTheme, current, rewrite, THEMES, BUILTIN };
})();

/* ─────────────────────────────────────────────────────────────────
   MODULE: Font Engine
───────────────────────────────────────────────────────────────── */
const Font = (() => {
  // Local key constants — Font loads before Utils
  const _K_THEME = 'ns-theme';
  const _K_FONT  = 'ns-font';

  const FONT_MAP = {
    auto:  null,
    clean: "'Inter', sans-serif",
    space: "'Orbitron', sans-serif",
    tac:   "'Rajdhani', sans-serif",
    code:  "'Fira Code', monospace",
    serif: "'Playfair Display', serif",
    mono:  "'Share Tech Mono', monospace",
    pixel: "'Press Start 2P', monospace",
  };

  function set(name) {
    if (!(name in FONT_MAP)) return;
    const root = document.documentElement;
    if (name === 'auto') {
      root.removeAttribute('data-font');
      root.style.removeProperty('--font-h');
      root.style.removeProperty('--font-b');
      root.style.removeProperty('--font-d');
      // Re-apply theme fonts
      const themeId = localStorage.getItem(_K_THEME) || 'nice';
      const theme = Theme.THEMES.find(t => t.id === themeId);
      if (theme?.data?.fonts) {
        Object.entries(theme.data.fonts).forEach(([k, v]) => root.style.setProperty(k, v));
      }
    } else {
      root.setAttribute('data-font', name);
      const family = FONT_MAP[name];
      root.style.setProperty('--font-h', family);
      root.style.setProperty('--font-b', family);
      root.style.setProperty('--font-d', family);
    }
    localStorage.setItem(_K_FONT, name);
    document.querySelectorAll('.fb').forEach(b => b.classList.remove('active'));
    document.querySelector(`.fb[data-fid="${name}"]`)?.classList.add('active');
  }

  function init() {
    const saved = localStorage.getItem(_K_FONT) || 'auto';
    set(saved);
  }

  return { set, init };
})();

/* ─────────────────────────────────────────────────────────────────
   MODULE: Matrix Rain (canvas)
───────────────────────────────────────────────────────────────── */
const MatrixRain = (() => {
  const canvas = document.getElementById('matrix-canvas');
  if (!canvas) return { toggle: () => {} };

  const ctx = canvas.getContext('2d');
  let _on = false, _raf = null;
  const chars = 'アカサタナハマヤラワ0123456789ABCDEF';
  let cols, drops;

  function _resize() {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
    cols  = Math.floor(canvas.width / 18);
    drops = Array(cols).fill(1);
  }

  let _lastDraw = 0;
  const _drawInterval = 80; // ms between frames (higher = slower rain)

  function _draw(time) {
    _raf = requestAnimationFrame(_draw);
    if (time - _lastDraw < _drawInterval) return;
    _lastDraw = time;

    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#00ff41';
    ctx.font = '15px monospace';
    for (let i = 0; i < cols; i++) {
      const ch = chars[Math.floor(Math.random() * chars.length)];
      ctx.fillText(ch, i * 18, drops[i] * 18);
      if (drops[i] * 18 > canvas.height && Math.random() > 0.975) drops[i] = 0;
      drops[i]++;
    }
  }

  function toggle(on) {
    _on = on;
    canvas.style.display = on ? 'block' : 'none';
    if (on) { _resize(); _draw(0); }
    else {
      if (_raf) { cancelAnimationFrame(_raf); _raf = null; }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  window.addEventListener('resize', () => { if (_on) _resize(); });
  return { toggle };
})();

/* ─────────────────────────────────────────────────────────────────
   MODULE: Gundam Particles (canvas) — Minovsky particle debris
───────────────────────────────────────────────────────────────── */
const GundamField = (() => {
  const canvas = document.getElementById('gundam-canvas');
  if (!canvas) return { toggle: () => {} };

  const ctx = canvas.getContext('2d');
  let _on = false, _raf = null;

  const PARTICLE_COUNT = 60;
  let particles = [];

  function _init() {
    particles = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      particles.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        size: 1 + Math.random() * 3,
        speedX: (Math.random() - 0.5) * 0.4,
        speedY: (Math.random() - 0.5) * 0.3,
        alpha: 0.15 + Math.random() * 0.4,
        // Color: mix of white debris, blue Minovsky, red thruster sparks
        color: i < 35 ? '#8090a8' : i < 50 ? '#4a7abb' : '#c04030',
        drift: Math.random() * Math.PI * 2,
        driftSpeed: 0.003 + Math.random() * 0.008,
        shape: Math.random() > 0.7 ? 'rect' : 'dot', // debris chunks vs particles
      });
    }
  }

  function _resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    _init();
  }

  let _lastDraw = 0;
  const _interval = 50;

  function _draw(time) {
    _raf = requestAnimationFrame(_draw);
    if (time - _lastDraw < _interval) return;
    _lastDraw = time;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.drift += p.driftSpeed;
      p.x += p.speedX + Math.sin(p.drift) * 0.2;
      p.y += p.speedY + Math.cos(p.drift) * 0.15;

      // Wrap around
      if (p.x < -10) p.x = canvas.width + 10;
      if (p.x > canvas.width + 10) p.x = -10;
      if (p.y < -10) p.y = canvas.height + 10;
      if (p.y > canvas.height + 10) p.y = -10;

      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      if (p.shape === 'rect') {
        // Angular debris chunks — rotated rectangles
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.drift * 2);
        ctx.fillRect(-p.size, -p.size * 0.4, p.size * 2, p.size * 0.8);
        ctx.restore();
      } else {
        ctx.fillRect(Math.floor(p.x), Math.floor(p.y), p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;
  }

  function toggle(on) {
    _on = on;
    canvas.style.display = on ? 'block' : 'none';
    if (on) { _resize(); _draw(0); }
    else {
      if (_raf) { cancelAnimationFrame(_raf); _raf = null; }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  window.addEventListener('resize', () => { if (_on) _resize(); });
  return { toggle };
})();

/* ─────────────────────────────────────────────────────────────────
   MODULE: 16-BIT Starfield (canvas) — parallax pixel starfield
───────────────────────────────────────────────────────────────── */
const StarField16 = (() => {
  const canvas = document.getElementById('snes-canvas');
  if (!canvas) return { toggle: () => {} };

  const ctx = canvas.getContext('2d');
  let _on = false, _raf = null;

  const STAR_COUNT = 120;
  const LAYERS = [
    { speed: 0.3, size: 1, color: '#4a4060', count: 50 },   // far — dim purple
    { speed: 0.8, size: 2, color: '#8a8070', count: 40 },   // mid — warm gray
    { speed: 1.8, size: 3, color: '#e8e0d0', count: 20 },   // near — bright
    { speed: 2.5, size: 4, color: '#e2b714', count: 10 },   // accent — gold twinkle
  ];

  let stars = [];

  function _init() {
    stars = [];
    LAYERS.forEach(layer => {
      for (let i = 0; i < layer.count; i++) {
        stars.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          speed: layer.speed + Math.random() * 0.3,
          size: layer.size,
          color: layer.color,
          twinkle: Math.random() * Math.PI * 2,
        });
      }
    });
  }

  function _resize() {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
    _init();
  }

  let _lastDraw = 0;
  const _interval = 50; // ~20fps for retro feel

  function _draw(time) {
    _raf = requestAnimationFrame(_draw);
    if (time - _lastDraw < _interval) return;
    _lastDraw = time;

    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Pixel grid overlay (subtle)
    ctx.fillStyle = 'rgba(255,255,255,0.012)';
    for (let x = 0; x < canvas.width; x += 4) {
      for (let y = 0; y < canvas.height; y += 4) {
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Draw and move stars
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      s.x -= s.speed;
      s.twinkle += 0.05;
      if (s.x < -4) { s.x = canvas.width + 4; s.y = Math.random() * canvas.height; }

      const alpha = 0.5 + 0.5 * Math.sin(s.twinkle);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.color;
      // Pixel-snapped rendering (no anti-alias feel)
      const px = Math.floor(s.x);
      const py = Math.floor(s.y);
      ctx.fillRect(px, py, s.size, s.size);
    }
    ctx.globalAlpha = 1;

    // Scanline overlay
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    for (let y = 0; y < canvas.height; y += 3) {
      ctx.fillRect(0, y, canvas.width, 1);
    }
  }

  function toggle(on) {
    _on = on;
    canvas.style.display = on ? 'block' : 'none';
    if (on) { _resize(); _draw(0); }
    else {
      if (_raf) { cancelAnimationFrame(_raf); _raf = null; }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  window.addEventListener('resize', () => { if (_on) _resize(); });
  return { toggle };
})();

/* ─────────────────────────────────────────────────────────────────
   MODULE: NICE App Controller
───────────────────────────────────────────────────────────────── */
const NICE = (() => {

  /* ── Sidebar ──
     Desktop: a docked sidebar, open by default, that the user can collapse
     to an icon rail (remembered). Phones: a drawer over the page, opened
     from the mobile bar, with the bottom tab bar as the main nav. */
  const _mobileMQ = window.matchMedia('(max-width:768px)');
  function _isMobile() { return _mobileMQ.matches; }

  function _applySidebarDefault(sidebar) {
    if (_isMobile()) { sidebar.classList.remove('open'); return; }
    sidebar.classList.toggle('open', localStorage.getItem(Utils.KEYS.sidebarCollapsed) !== '1');
  }

  function _initSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const overlay = document.getElementById('sidebar-overlay');

    _applySidebarDefault(sidebar);
    _mobileMQ.addEventListener('change', () => _applySidebarDefault(sidebar));

    // Sidebar header toggle: collapses the sidebar to the rail or opens it
    // again (and remembers the choice); on phones it closes the drawer.
    const toggle = document.getElementById('app-sidebar-toggle');
    const syncToggle = () => {
      if (!toggle) return;
      const open = sidebar.classList.contains('open');
      const label = open ? 'Close sidebar' : 'Open sidebar';
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', label);
      toggle.dataset.tip = label;
    };
    if (toggle) {
      toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = !sidebar.classList.contains('open');
        sidebar.classList.toggle('open', open);
        if (!_isMobile()) {
          if (open) localStorage.removeItem(Utils.KEYS.sidebarCollapsed);
          else localStorage.setItem(Utils.KEYS.sidebarCollapsed, '1');
        }
      });
      new MutationObserver(syncToggle).observe(sidebar, { attributes: true, attributeFilter: ['class'] });
      syncToggle();
    }
    // Back and forward walk this page's own history. With the Navigation
    // API they switch off where the next step would leave the app (the tab's
    // first entry, or a page before it); without it (older Safari and
    // Firefox) they act like the browser's own, so Back can leave there.
    const backBtn = document.getElementById('app-nav-back');
    const fwdBtn = document.getElementById('app-nav-forward');
    const nav = window.navigation;
    const _inApp = (e) => { try { const u = new URL(e.url); return u.origin === location.origin && u.pathname === location.pathname; } catch { return false; } };
    const _neighbour = (step) => {
      if (!nav || !nav.entries || !nav.currentEntry) return null;
      return nav.entries().find(e => e.index === nav.currentEntry.index + step) || null;
    };
    const syncHistory = () => {
      if (!nav || !nav.entries || !nav.currentEntry) return;
      const back = _neighbour(-1), fwd = _neighbour(1);
      if (backBtn) backBtn.disabled = !(back && _inApp(back));
      if (fwdBtn) fwdBtn.disabled = !(fwd && _inApp(fwd));
    };
    backBtn?.addEventListener('click', () => { if (!backBtn.disabled) history.back(); });
    fwdBtn?.addEventListener('click', () => { if (!fwdBtn.disabled) history.forward(); });
    if (nav && nav.addEventListener) nav.addEventListener('currententrychange', syncHistory);
    window.addEventListener('hashchange', syncHistory);
    syncHistory();

    // Hover labels for the sidebar's icon buttons: one label on <body>, so
    // nothing in the sidebar clips it. Under the button, or beside it on
    // the collapsed rail. Mouse hover or keyboard focus only (a tap on a
    // phone leaves no label behind).
    const tip = document.createElement('div');
    tip.className = 'side-tip';
    tip.setAttribute('aria-hidden', 'true');
    tip.hidden = true;
    document.body.appendChild(tip);
    const showTip = (el) => {
      const text = el.dataset.tip;
      if (!text) return;
      tip.textContent = text;
      tip.hidden = false;
      const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      const rail = !sidebar.classList.contains('open') && !_isMobile();
      let left, top;
      if (rail) { left = r.right + 8; top = r.top + r.height / 2 - h / 2; }
      else { left = r.left + r.width / 2 - w / 2; top = r.bottom + 6; }
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      tip.style.setProperty('--tip-x', Math.round(left) + 'px');
      tip.style.setProperty('--tip-y', Math.round(top) + 'px');
    };
    const hideTip = () => { tip.hidden = true; };
    // Only the header's buttons, and Search on the rail (open,
    // they show their own words). The Themes panel draws its own labels.
    const tipTarget = (node) => {
      const el = node && node.closest && node.closest('.side-header [data-tip], .side-actions [data-tip]');
      if (!el) return null;
      if (el.closest('.side-actions') && sidebar.classList.contains('open')) return null;
      return el;
    };
    sidebar.addEventListener('pointerover', (e) => {
      const el = tipTarget(e.target);
      if (el && e.pointerType === 'mouse') showTip(el);
    });
    sidebar.addEventListener('pointerout', (e) => {
      const el = tipTarget(e.target);
      if (el && !el.contains(e.relatedTarget)) hideTip();
    });
    sidebar.addEventListener('focusin', (e) => {
      const el = tipTarget(e.target);
      if (el && el.matches(':focus-visible')) showTip(el);
    });
    sidebar.addEventListener('focusout', hideTip);
    sidebar.addEventListener('click', hideTip);
    window.addEventListener('scroll', hideTip, true);
    window.addEventListener('hashchange', hideTip);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTip(); });
    new MutationObserver(hideTip).observe(sidebar, { attributes: true, attributeFilter: ['class'] });
    document.getElementById('side-search')?.addEventListener('click', () => {
      if (typeof CommandPalette !== 'undefined' && CommandPalette.open) CommandPalette.open();
    });
    // NICE / Code switch: the mode the page on screen belongs to (a
    // Blueprints page has no button there for now, so neither lights).
    // NICE's own button keeps Router's aria-current (it is a home link).
    const syncMode = () => {
      const mode = _modeOf();
      document.documentElement.dataset.appMode = mode;
      document.querySelectorAll('.app-mode-btn').forEach(b => {
        const on = b.dataset.mode === mode;
        b.classList.toggle('is-on', on);
        if (b.dataset.mode === 'nice') return;
        if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
    };
    window.addEventListener('nice:navsync', syncMode);
    window.addEventListener('hashchange', syncMode);
    syncMode();

    const mobileToggle = document.getElementById('mobile-sidebar-toggle');
    if (mobileToggle) {
      mobileToggle.addEventListener('click', () => {
        sidebar.classList.toggle('open');
      });
    }

    if (overlay) {
      overlay.addEventListener('click', () => {
        sidebar.classList.remove('open');
      });
    }

    // The phone drawer closes on an outside tap and after navigating. The
    // docked desktop sidebar stays put.
    document.addEventListener('click', (e) => {
      if (!_isMobile() || !sidebar.classList.contains('open')) return;
      if (sidebar.contains(e.target)) return;
      if (e.target.closest('#mobile-sidebar-toggle, .preview-panel, .nice-monitor, .app-hud-panel')) return;
      sidebar.classList.remove('open');
    });
    sidebar.addEventListener('click', (e) => {
      if (!_isMobile()) return;
      // Themes opens a panel inside the sidebar, so the drawer stays open.
      if (e.target.closest('#btn-hud')) return;
      if (e.target.closest('.side-link, [data-home-link], .side-popover-item, .side-menu-id')) sidebar.classList.remove('open');
    });

    _initSidebarShips();

    // Swipe gesture to open/close sidebar on mobile
    _initSwipeGesture(sidebar, overlay);

    // Close button inside sidebar drawer
    const closeBtn = document.getElementById('sidebar-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        sidebar.classList.remove('open');
      });
    }

    // Account menu: the button in the sidebar footer opens it.
    const moreBtn = document.getElementById('side-more-btn');
    const popover = document.getElementById('side-popover');
    if (moreBtn && popover) {
      const setMenu = (open) => {
        popover.classList.toggle('open', open);
        moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        // The button's dot stands in for the rows' dots only while the menu is closed.
        _updateAlertIndicators();
      };
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        // The collapsed rail has no room for the menu, so the button goes to Settings.
        if (!sidebar.classList.contains('open')) {
          window.location.hash = '#/settings';
          return;
        }
        setMenu(!popover.classList.contains('open'));
      });
      document.addEventListener('click', (e) => {
        if (popover.classList.contains('open') && !popover.contains(e.target) && !moreBtn.contains(e.target)) setMenu(false);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && popover.classList.contains('open')) { setMenu(false); moreBtn.focus(); }
      });
      // Any row closes the menu. Rows marked data-soon are not built yet.
      popover.addEventListener('click', (e) => {
        const row = e.target.closest('.side-popover-item, .side-menu-id');
        if (!row) return;
        setMenu(false);
        // A plain toast: nothing is saved to Alerts for a row that does nothing yet.
        if (row.hasAttribute('data-soon') && typeof Notify !== 'undefined' && Notify.toast) {
          Notify.toast(row.querySelector('span')?.textContent || 'Not available', 'This is not available yet.');
        }
      });
      // Export data button
      const exportBtn = document.getElementById('btn-export-data');
      if (exportBtn) {
        exportBtn.addEventListener('click', () => {
          popover.classList.remove('open');
          // Dispatch the registered command so chat, Cmd+K, and this button
          // share one definition (command bus, Phase 4).
          if (typeof ToolRegistry !== 'undefined') ToolRegistry.execute('export-data').catch(() => {});
        });
      }
      // Log out button
      const logoutBtn = document.getElementById('btn-logout');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
          popover.classList.remove('open');
          await signOut();
        });
      }
    }

    _initConversations();
  }

  /* ── Sidebar: your spaceships ──
     One link per spaceship the user runs (catalog activations plus Crew
     Designer ships, the same set the crew view's picker offers), each
     opening that ship's crew view. Router skips these links (their href
     carries ?ship=), so this module highlights the one on screen. No
     heading: the whole list is projects. Each row's dot button opens a
     menu of what can be done to that one ship. The add link and the menu
     read the noun from Terminology ("project" in the default look), so
     the list redraws on theme change. */
  // Which mode a page belongs to: Code while #/code is open, Blueprints on
  // the spaceship pages, NICE on its chats. Pages of no mode (Settings,
  // Profile, Wallet…) keep the mode they were opened from.
  const _onCodeRoute = () => /^#\/code(\?|$)/.test(location.hash);
  const _BLUEPRINT_ROUTE = /^#\/(blueprints|bridge|crew|ship|outbox|missions|space|chat|library|agents|spaceships|dock|log|analytics|cost|board|workflows|connectors)(\/|\?|$)/;
  const _NICE_ROUTE = /^#\/(project\/|chat\/|$|\?)|^#?$/;
  let _lastMode = 'nice';
  function _modeOf() {
    const h = location.hash || '';
    if (_onCodeRoute()) _lastMode = 'code';
    else if (_NICE_ROUTE.test(h)) _lastMode = 'nice';
    else if (_BLUEPRINT_ROUTE.test(h)) _lastMode = 'blueprints';
    return _lastMode;
  }
  let _sidebarMode = null;

  function _renderSidebarShips() {
    const el = document.getElementById('side-ships');
    if (!el) return;
    _sidebarMode = _modeOf();
    if (_sidebarMode === 'code') { _renderSidebarFolders(); return; }
    _folderSeq++;
    if (_sidebarMode === 'nice') { _renderSidebarChats(); return; }
    const esc = Utils.esc;
    const ships = (typeof Blueprints !== 'undefined' && Blueprints.getUserShips) ? Blueprints.getUserShips() : [];
    const noun = Terminology.label('spaceship');
    const nounLower = Terminology.label('spaceship', { lowercase: true });
    const addLabel = ships.length ? `New ${nounLower}` : `Add ${Terminology.article('spaceship')} ${nounLower}`;
    const refocus = _menuFocus('ship');
    _closeShipMenu();
    el.innerHTML = `
      ${ships.map(s => {
        const name = s.name || noun;
        return `<div class="side-ship-row">
          <a href="#/crew?ship=${encodeURIComponent(s.id)}" class="side-link side-ship" data-ship="${Utils.escAttr(s.id)}" title="${Utils.escAttr(name)}">
            <b class="side-ship-mark" aria-hidden="true">${esc(Utils.initials(name))}</b>
            <span>${esc(name)}</span>
            <i class="nav-alert-dot side-ship-dot" hidden></i>
          </a>
          <button type="button" class="side-ship-more" data-ship="${Utils.escAttr(s.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${Utils.escAttr(name + ' options')}">
            <svg class="icon icon-sm" fill="currentColor" aria-hidden="true"><use href="#icon-more"/></svg>
          </button>
        </div>`;
      }).join('')}
      <a href="#/blueprints?tab=spaceship" class="side-link side-ship-new" title="${Utils.escAttr(addLabel)}">
        <svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><use href="#icon-plus"/></svg>
        <span>${esc(addLabel)}</span>
      </a>`;
    if (refocus) el.querySelector(`.side-ship-more[data-ship="${CSS.escape(refocus)}"]`)?.focus();
    _highlightSidebarShip();
    _updateAlertIndicators();
  }

  /* ── Sidebar in NICE: projects and their chats, then loose chats ──
     A project opens to its own page; its chats sit under it. Chats made
     outside any project follow under Chats. Every row's dot button opens
     its menu, and Rename turns the row into a box in place (no prompt(),
     which the desktop app does not have). Links carry no query, so Router
     highlights the open one. */
  let _renaming = null; // { kind, id } while a row is being renamed
  let _chatListShown = null;
  const _chatListKey = () => JSON.stringify([
    ChatStore.projects().map(p => [p.id, p.name, ChatStore.chats(p.id).map(c => [c.id, c.title])]),
    ChatStore.chats(null).map(c => [c.id, c.title]),
  ]);

  function _chatRowHTML(c, nested) {
    const title = c.title || 'New chat';
    return `<div class="side-ship-row side-chat-row${nested ? ' is-nested' : ''}" data-row="chat:${Utils.escAttr(c.id)}">
        <a href="#/chat/${encodeURIComponent(c.id)}" class="side-link side-chat" data-chat="${Utils.escAttr(c.id)}" title="${Utils.escAttr(title)}"><span>${Utils.esc(title)}</span></a>
        <button type="button" class="side-ship-more" data-chat="${Utils.escAttr(c.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${Utils.escAttr(title + ' options')}">
          <svg class="icon icon-sm" fill="currentColor" aria-hidden="true"><use href="#icon-more"/></svg>
        </button>
      </div>`;
  }

  function _renderSidebarChats() {
    const el = document.getElementById('side-ships');
    if (!el || typeof ChatStore === 'undefined') return;
    if (_renaming && el.querySelector('.side-rename')) return; // redraws after the rename
    const esc = Utils.esc, attr = Utils.escAttr;
    const plus = '<svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><use href="#icon-plus"/></svg>';
    const projects = ChatStore.projects();
    const loose = ChatStore.chats(null);
    _chatListShown = _chatListKey();
    const refocus = _menuFocus('project') || _menuFocus('chat');
    _closeShipMenu();
    el.innerHTML = `
      <section class="side-group" aria-labelledby="side-group-projects">
        <div class="side-group-hdr"><h2 id="side-group-projects">Projects</h2><button type="button" class="side-group-add" data-new="project" aria-label="New project" title="New project">${plus}</button></div>
        ${projects.map(p => `<div class="side-ship-row side-project-row" data-row="project:${attr(p.id)}">
            <a href="#/project/${encodeURIComponent(p.id)}" class="side-link side-project" data-project="${attr(p.id)}" title="${attr(p.name)}">
              <svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#icon-folder"/></svg>
              <span>${esc(p.name)}</span>
            </a>
            <button type="button" class="side-ship-more" data-project="${attr(p.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${attr(p.name + ' options')}">
              <svg class="icon icon-sm" fill="currentColor" aria-hidden="true"><use href="#icon-more"/></svg>
            </button>
          </div>
          ${ChatStore.chats(p.id).map(c => _chatRowHTML(c, true)).join('')}`).join('')}
        ${projects.length ? '' : '<p class="side-empty">No projects yet</p>'}
      </section>
      <section class="side-group" aria-labelledby="side-group-chats">
        <div class="side-group-hdr"><h2 id="side-group-chats">Chats</h2><button type="button" class="side-group-add" data-new="chat" aria-label="New chat" title="New chat">${plus}</button></div>
        ${loose.map(c => _chatRowHTML(c, false)).join('')}
        ${loose.length ? '' : '<p class="side-empty">No chats yet</p>'}
      </section>`;
    if (refocus) el.querySelector(`.side-ship-more[data-project="${CSS.escape(refocus)}"], .side-ship-more[data-chat="${CSS.escape(refocus)}"]`)?.focus();
    if (typeof Router !== 'undefined' && Router.syncNav) Router.syncNav();
    if (_renaming) _startRename(_renaming.kind, _renaming.id);
  }

  function _startRename(kind, id) {
    const row = document.querySelector(`#side-ships [data-row="${kind}:${CSS.escape(id)}"]`);
    const item = kind === 'project' ? ChatStore.project(id) : ChatStore.chat(id);
    if (!row || !item) { _renaming = null; return; }
    _renaming = { kind, id };
    row.classList.add('is-renaming');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'side-rename';
    input.maxLength = kind === 'project' ? ChatStore.NAME_MAX : ChatStore.TITLE_MAX;
    input.value = kind === 'project' ? item.name : (item.title || '');
    input.setAttribute('aria-label', kind === 'project' ? 'Project name' : 'Chat name');
    row.insertBefore(input, row.firstChild);
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      _renaming = null;
      if (save) {
        if (kind === 'project') ChatStore.renameProject(id, input.value);
        else ChatStore.renameChat(id, input.value);
      }
      _renderSidebarChats();
      document.querySelector(`#side-ships .side-ship-more[data-${kind}="${CSS.escape(id)}"]`)?.focus();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    input.focus();
    input.select();
  }

  function _chatAction(kind, act, id) {
    if (kind === 'project') {
      const p = ChatStore.project(id);
      if (!p) return;
      if (act === 'new-chat') NiceChatView.newChat(id);
      else if (act === 'rename') _startRename('project', id);
      else if (act === 'delete') {
        const n = ChatStore.chats(id).length;
        const also = n ? ` Its ${n === 1 ? 'chat goes' : n + ' chats go'} with it.` : '';
        if (window.confirm(`Delete the project "${p.name}"?${also} This can't be undone.`)) ChatStore.deleteProject(id);
      }
    } else {
      const c = ChatStore.chat(id);
      if (!c) return;
      if (act === 'rename') _startRename('chat', id);
      else if (act === 'delete' && window.confirm(`Delete the chat "${c.title || 'New chat'}"? This can't be undone.`)) ChatStore.deleteChat(id);
    }
  }

  /* ── Sidebar in Code: the desktop app's recent folders ──
     Code works on a folder, not a project, so while it is open the list
     shows the folders it has opened, newest first, the open one marked.
     The desktop app keeps the list and opens an entry only by its id, so
     the page never hands it a path. Links carry a query so Router leaves
     their highlighting to this module. */
  let _folderSeq = 0;
  let _currentFolder = null;

  async function _renderSidebarFolders() {
    const el = document.getElementById('side-ships');
    if (!el) return;
    const seq = ++_folderSeq;
    const host = window.NiceDesktop && window.NiceDesktop.code;
    let folders = [];
    if (host && host.recent) { try { folders = await host.recent(); } catch { folders = []; } }
    if (seq !== _folderSeq || !_onCodeRoute()) return;
    const esc = Utils.esc;
    // Folder names and paths come from disk, where a name may hold quotes.
    const attr = Utils.escAttr;
    const refocus = _menuFocus('folder');
    _closeShipMenu();
    el.innerHTML = `
      ${folders.map(f => `<div class="side-ship-row">
          <a href="#/code?folder=${encodeURIComponent(f.id)}" class="side-link side-folder" data-folder="${attr(f.id)}" title="${attr(f.root)}">
            <b class="side-ship-mark" aria-hidden="true">${esc(Utils.initials(f.name))}</b>
            <span>${esc(f.name)}</span>
          </a>
          <button type="button" class="side-ship-more" data-folder="${attr(f.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${attr(f.name + ' options')}">
            <svg class="icon icon-sm" fill="currentColor" aria-hidden="true"><use href="#icon-more"/></svg>
          </button>
        </div>`).join('')}
      ${host ? `<a href="#/code?open=folder" class="side-link side-ship-new side-folder-open" title="Open folder">
        <svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><use href="#icon-plus"/></svg>
        <span>Open folder</span>
      </a>` : ''}`;
    _currentFolder = (folders.find(f => f.current) || {}).id || null;
    _highlightSidebarFolder();
    if (refocus) el.querySelector(`.side-ship-more[data-folder="${CSS.escape(refocus)}"]`)?.focus();
  }

  // Router clears links that carry a query on every route change, so the
  // open folder is marked again on nice:navsync, as the projects are.
  function _highlightSidebarFolder() {
    document.querySelectorAll('#side-ships .side-folder').forEach(a => {
      const on = _onCodeRoute() && a.dataset.folder === _currentFolder;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function _highlightSidebarShip() {
    const onCrew = Router.path() === '/crew';
    const current = localStorage.getItem(Utils.KEYS.mcShip);
    document.querySelectorAll('#side-ships .side-ship').forEach(a => {
      const on = onCrew && a.dataset.ship === current;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  /* ── The menu behind a project row's dot button ──
     One menu element, moved beside whichever button opened it. Every row
     acts on its own ship: the Diagram makes it the current ship first (the
     Schematic shows the current one), the details page takes its id, and
     Remove asks first through the Blueprints confirm. */
  let _shipMenu = null;
  let _shipMenuBtn = null;

  // The id of the row whose menu holds focus, when it is of this kind, so a
  // redraw can put focus back on that row's new button.
  const _menuFocus = (kind) => (_shipMenu && _shipMenu.dataset.kind === kind && _shipMenu.contains(document.activeElement)) ? _shipMenu.dataset.id : null;

  function _shipMenuEl() {
    if (_shipMenu) return _shipMenu;
    _shipMenu = document.createElement('div');
    _shipMenu.className = 'side-popover side-ship-menu';
    _shipMenu.id = 'side-ship-menu';
    _shipMenu.setAttribute('role', 'menu');
    document.body.appendChild(_shipMenu);
    _shipMenu.addEventListener('click', (e) => {
      const item = e.target.closest('[data-act]');
      if (!item) return;
      const { id, kind } = _shipMenu.dataset;
      _closeShipMenu();
      if (kind === 'folder') _folderAction(item.dataset.act, id);
      else if (kind === 'project' || kind === 'chat') _chatAction(kind, item.dataset.act, id);
      else _shipAction(item.dataset.act, id);
    });
    _shipMenu.addEventListener('keydown', (e) => {
      const items = [..._shipMenu.querySelectorAll('[role="menuitem"]')];
      const at = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); const btn = _shipMenuBtn; _closeShipMenu(); btn?.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]?.focus(); }
      // Back on the button first, so Tab carries on from the row, not from
      // the end of the page where the menu lives.
      else if (e.key === 'Tab') { const btn = _shipMenuBtn; _closeShipMenu(); btn?.focus(); }
    });
    return _shipMenu;
  }

  function _openShipMenu(btn) {
    const menu = _shipMenuEl();
    const icon = (name) => `<svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
    const item = (act, ic, label) => `<button type="button" class="side-popover-item" role="menuitem" data-act="${act}">${icon(ic)}<span>${Utils.esc(label)}</span></button>`;
    const divider = '<div class="side-divider" role="separator"></div>';
    if (btn.dataset.project || btn.dataset.chat) {
      const kind = btn.dataset.project ? 'project' : 'chat';
      const id = btn.dataset[kind];
      const entry = kind === 'project' ? ChatStore.project(id) : ChatStore.chat(id);
      if (!entry) return;
      const name = kind === 'project' ? entry.name : (entry.title || 'New chat');
      menu.dataset.kind = kind;
      menu.dataset.id = id;
      menu.setAttribute('aria-label', `${name} options`);
      menu.innerHTML = (kind === 'project' ? item('new-chat', 'plus', 'New chat') : '')
        + item('rename', 'edit', 'Rename') + divider + item('delete', 'x', 'Delete');
    } else if (btn.dataset.folder) {
      const id = btn.dataset.folder;
      const name = btn.closest('.side-ship-row')?.querySelector('.side-folder span')?.textContent || 'Folder';
      menu.dataset.kind = 'folder';
      menu.dataset.id = id;
      menu.setAttribute('aria-label', `${name} options`);
      menu.innerHTML = item('reveal', 'folder', window.NiceDesktop?.platform === 'darwin' ? 'Show in Finder' : 'Show in folder')
        + divider + item('forget', 'x', 'Remove from list');
    } else {
      const id = btn.dataset.ship;
      const ship = Blueprints.getUserShips().find(s => String(s.id) === id);
      if (!ship) return;
      const noun = Terminology.label('spaceship');
      menu.dataset.kind = 'ship';
      menu.dataset.id = id;
      menu.setAttribute('aria-label', `${ship.name || noun} options`);
      menu.innerHTML = item('diagram', 'network', 'Diagram') + item('details', 'settings', `${noun} details`)
        + divider + item('remove', 'x', 'Remove');
    }
    if (_shipMenuBtn) _shipMenuBtn.setAttribute('aria-expanded', 'false');
    _shipMenuBtn = btn;
    btn.setAttribute('aria-expanded', 'true');
    btn.closest('.side-ship-row')?.classList.add('menu-open');
    menu.classList.add('open');
    const r = btn.getBoundingClientRect();
    const w = menu.offsetWidth, h = menu.offsetHeight;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = r.bottom + 4;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 4) : below;
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.querySelector('[role="menuitem"]')?.focus();
  }

  function _closeShipMenu() {
    if (!_shipMenu || !_shipMenu.classList.contains('open')) return;
    _shipMenu.classList.remove('open');
    if (_shipMenuBtn) {
      _shipMenuBtn.setAttribute('aria-expanded', 'false');
      _shipMenuBtn.closest('.side-ship-row')?.classList.remove('menu-open');
    }
    _shipMenuBtn = null;
  }

  function _shipAction(act, id) {
    const ship = Blueprints.getUserShips().find(s => String(s.id) === id);
    if (!ship) return;
    if (act === 'diagram') {
      try {
        localStorage.setItem(Utils.KEYS.mcShip, id);
        window.dispatchEvent(new StorageEvent('storage', { key: Utils.KEYS.mcShip, newValue: id }));
      } catch {}
      Router.navigate('#/bridge?tab=schematic');
    } else if (act === 'details') {
      Router.navigate('#/bridge/spaceships/' + encodeURIComponent(id));
    } else if (act === 'remove' && typeof BlueprintsView !== 'undefined' && BlueprintsView.confirmDeactivate) {
      const noun = Terminology.label('spaceship');
      const name = ship.name || noun;
      BlueprintsView.confirmDeactivate(name, async () => {
        const path = Router.path();
        const showing = (path === '/crew' && localStorage.getItem(Utils.KEYS.mcShip) === id)
          || path === '/bridge/spaceships/' + encodeURIComponent(id);
        await Blueprints.deactivateShip(id);
        if (typeof Notify !== 'undefined') Notify.send({ title: `${noun} removed`, message: `${name} has been removed.`, type: 'info' });
        if (showing) Router.navigate('#/blueprints/home');
      });
    }
  }

  async function _folderAction(act, id) {
    const host = window.NiceDesktop && window.NiceDesktop.code;
    if (!host) return;
    try {
      if (act === 'reveal') await host.revealRecent(id);
      else if (act === 'forget') { await host.forgetRecent(id); _renderSidebarShips(); }
    } catch (e) {
      if (typeof Notify !== 'undefined') Notify.send({ title: 'Could not do that', message: e.message || String(e), type: 'error' });
      _renderSidebarShips();
    }
  }

  function _initSidebarShips() {
    const list = document.getElementById('side-ships');
    list?.addEventListener('click', (e) => {
      const btn = e.target.closest('.side-ship-more');
      if (btn) {
        e.preventDefault();
        if (_shipMenuBtn === btn) _closeShipMenu();
        else _openShipMenu(btn);
        return;
      }
      const add = e.target.closest('.side-group-add');
      if (add) {
        if (add.dataset.new === 'project') NiceChatView.newProject();
        else NiceChatView.newChat(null);
        return;
      }
      // Folder links never navigate: Code is already open, and the folder
      // opens through CodeView so the conversation resets with it.
      const folder = e.target.closest('.side-folder, .side-folder-open');
      if (!folder || typeof CodeView === 'undefined') return;
      e.preventDefault();
      if (folder.classList.contains('side-folder-open')) CodeView.openFolder();
      else if (!folder.classList.contains('active')) CodeView.openRecent(folder.dataset.folder);
    });
    document.addEventListener('nice:code-folder', _renderSidebarShips);
    if (typeof ChatStore !== 'undefined') {
      // Replies landing change no row, so they leave the list (and an open
      // row menu) alone; a new chat, a title, a rename or a delete redraws.
      document.addEventListener(ChatStore.EVENT, () => { if (_sidebarMode === 'nice' && _chatListKey() !== _chatListShown) _renderSidebarChats(); });
      document.addEventListener('nice:chat-rename', (e) => {
        const d = e.detail || {};
        if (_sidebarMode !== 'nice' || !d.id) return;
        _renaming = { kind: d.kind, id: d.id };
        _renderSidebarChats();
      });
    }
    window.addEventListener('hashchange', () => { if (_modeOf() !== _sidebarMode) _renderSidebarShips(); });
    list?.addEventListener('scroll', _closeShipMenu, { passive: true });
    document.addEventListener('pointerdown', (e) => {
      if (!_shipMenuBtn) return;
      if (e.target.closest('#side-ship-menu') || e.target.closest('.side-ship-more') === _shipMenuBtn) return;
      _closeShipMenu();
    });
    window.addEventListener('resize', _closeShipMenu);
    const sidebar = document.querySelector('.app-sidebar');
    if (sidebar) new MutationObserver(_closeShipMenu).observe(sidebar, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('hashchange', _closeShipMenu);
    _renderSidebarShips();
    State.on('spaceships', _renderSidebarShips);
    State.on('user', _renderSidebarShips);
    document.addEventListener('nice:theme-change', _renderSidebarShips);
    window.addEventListener('nice:navsync', _highlightSidebarShip);
    window.addEventListener('nice:navsync', _highlightSidebarFolder);
    window.addEventListener('storage', (e) => { if (e.key === Utils.KEYS.mcShip) _highlightSidebarShip(); });
  }

  /* ── Saved conversations: the Space chat history kept in localStorage ── */
  const CONVS_KEY = Utils.KEYS.conversations;
  const ACTIVE_CONV_KEY = Utils.KEYS.activeConv;

  function _getConversations() {
    try { return JSON.parse(localStorage.getItem(CONVS_KEY) || '[]'); } catch { return []; }
  }
  function _saveConversations(convs) {
    try { localStorage.setItem(CONVS_KEY, JSON.stringify(convs)); } catch {}
  }
  function _getActiveConvId() { return localStorage.getItem(ACTIVE_CONV_KEY); }
  function _setActiveConvId(id) { localStorage.setItem(ACTIVE_CONV_KEY, id); }

  function _migrateMessages() {
    // One-time migration: move flat nice-ai-messages into first conversation
    const convs = _getConversations();
    if (convs.length > 0) return;
    try {
      const raw = localStorage.getItem(Utils.KEYS.aiMessages);
      const msgs = raw ? JSON.parse(raw) : [];
      if (msgs.length > 0) {
        const firstUserMsg = msgs.find(m => m.role === 'user');
        const title = firstUserMsg ? firstUserMsg.text.slice(0, 40) : 'Chat';
        const conv = {
          id: 'conv-' + Date.now(),
          title,
          createdAt: msgs[0].ts || Date.now(),
          updatedAt: msgs[msgs.length - 1].ts || Date.now(),
          pinned: false,
          messages: msgs,
        };
        _saveConversations([conv]);
        _setActiveConvId(conv.id);
      }
    } catch {}
  }

  function _newConversation() {
    // Persist the active chat's latest messages before we switch away.
    _saveActiveConversation();

    const convs = _getConversations();
    const activeId = _getActiveConvId();
    const active = convs.find(c => c.id === activeId);

    // Idempotency: if the active chat is already empty, just focus it
    // instead of piling up duplicate "New Chat" entries.
    if (active && (active.messages || []).length === 0) {
      window.location.hash = '#/space';
      if (typeof PromptPanel !== 'undefined' && PromptPanel._reload) PromptPanel._reload();
      return;
    }

    const conv = {
      id: 'conv-' + Date.now(),
      title: 'New Chat',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      pinned: false,
      messages: [],
    };
    convs.unshift(conv);
    _saveConversations(convs);
    _setActiveConvId(conv.id);
    localStorage.setItem(Utils.KEYS.aiMessages, '[]');
    if (typeof PromptPanel !== 'undefined' && PromptPanel._reload) PromptPanel._reload();
    window.location.hash = '#/space';
  }

  function _saveActiveConversation() {
    let msgs;
    try { msgs = JSON.parse(localStorage.getItem(Utils.KEYS.aiMessages) || '[]'); } catch { return false; }
    const id = _getActiveConvId();

    // No active conversation yet: adopt an in-flight top-level NICE chat
    // the moment it has messages, without waiting for a reload to trigger
    // _migrateMessages.
    if (!id) {
      if (!msgs.length) return false;
      const convs = _getConversations();
      const firstUser = msgs.find(m => m.role === 'user');
      const conv = {
        id: 'conv-' + Date.now(),
        title: firstUser ? firstUser.text.slice(0, 40) : 'New Chat',
        createdAt: (msgs[0] && msgs[0].ts) || Date.now(),
        updatedAt: Date.now(),
        pinned: false,
        messages: msgs,
      };
      convs.unshift(conv);
      _saveConversations(convs);
      _setActiveConvId(conv.id);
      return true;
    }

    const convs = _getConversations();
    const conv = convs.find(c => c.id === id);
    if (!conv) return false;
    conv.messages = msgs;
    conv.updatedAt = Date.now();
    if (msgs.length > 0 && conv.title === 'New Chat') {
      const firstUser = msgs.find(m => m.role === 'user');
      if (firstUser) conv.title = firstUser.text.slice(0, 40);
    }
    _saveConversations(convs);
    return true;
  }

  let _chatSavedTimer = null;
  function _onChatSaved() {
    clearTimeout(_chatSavedTimer);
    _chatSavedTimer = setTimeout(_saveActiveConversation, 600);
  }

  function _initConversations() {
    _migrateMessages();

    // Auto-save active conversation periodically
    setInterval(_saveActiveConversation, 30000);
    window.addEventListener('beforeunload', _saveActiveConversation);

    // A top-level NICE chat just persisted messages: adopt or refresh its
    // saved conversation. Debounced so a burst of saves coalesces into one.
    document.addEventListener('nice:chat-saved', _onChatSaved);
  }

  /* ── Ship → Theme auto-switching ── */
  /* Ship-theme: switching ships triggers theme check via storage event */
  function _initShipThemeWatcher() {
    window.addEventListener('storage', (e) => {
      if (e.key === Utils.KEYS.mcShip) _checkShipTheme(e.newValue);
    });
  }

  function _checkShipTheme(shipId) {
    if (!shipId) return;
    let search = shipId.toLowerCase();
    if (typeof Blueprints !== 'undefined') {
      const rawId = shipId.replace(/^bp-/, '');
      const ship = Blueprints.getSpaceship(rawId) || Blueprints.getSpaceship(shipId);
      if (ship) search += ' ' + (ship.name || '').toLowerCase();
    }
    if (search.includes('enterprise') || search.includes('ncc-1701')) {
      if (localStorage.getItem(Utils.KEYS.theme) !== 'lcars') {
        Theme.set('lcars');
        if (typeof Notify !== 'undefined') Notify.send({ title: 'Theme Activated', message: 'LCARS interface engaged.', type: 'system' });
      }
    }
  }

  /* ── Mobile swipe gesture for sidebar ── */
  function _initSwipeGesture(sidebar, overlay) {
    if (!sidebar || !overlay) return;

    let _touchStartX = 0;
    let _touchStartY = 0;
    let _tracking = false;
    const SWIPE_THRESHOLD = 50;
    const EDGE_ZONE = 30; // px from left edge to trigger open

    document.addEventListener('touchstart', (e) => {
      _touchStartX = e.touches[0].clientX;
      _touchStartY = e.touches[0].clientY;
      // Only track if starting from left edge (for open) or sidebar is open (for close)
      _tracking = (_touchStartX <= EDGE_ZONE) || sidebar.classList.contains('open');
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
      if (!_tracking || window.innerWidth > 768) return;
      _tracking = false;

      const touchEndX = e.changedTouches[0].clientX;
      const touchEndY = e.changedTouches[0].clientY;
      const deltaX = touchEndX - _touchStartX;
      const deltaY = Math.abs(touchEndY - _touchStartY);

      // Only register horizontal swipes (deltaX > deltaY)
      if (deltaY > Math.abs(deltaX)) return;

      if (deltaX > SWIPE_THRESHOLD && _touchStartX <= EDGE_ZONE && !sidebar.classList.contains('open')) {
        // Swipe right from edge → open
        sidebar.classList.add('open');
      } else if (deltaX < -SWIPE_THRESHOLD && sidebar.classList.contains('open')) {
        // Swipe left → close
        sidebar.classList.remove('open');
      }
    }, { passive: true });
  }

  /* ── Header user info (Name) ── */
  let _planUserId = null;   // the account whose subscription has finished loading
  document.addEventListener('nice:subscription-change', (e) => {
    _planUserId = e.detail?.userId || null;
    _updateHeaderUser();
  });

  function _updateHeaderUser() {
    const user = State.get('user');
    const nameEl = document.getElementById('hdr-username');
    if (!nameEl) return;
    const meta = user?.user_metadata || {};
    const name = String(meta.display_name || user?.email?.split('@')[0] || '');
    nameEl.textContent = name || Terminology.label('account');

    // The plan shows only once this account's subscription has loaded, so it
    // never reads "Free" for a paying user or carries over from another account.
    const planEl = document.getElementById('side-account-plan');
    if (planEl) {
      const paywall = !(window.NICE_CONFIG && window.NICE_CONFIG.paywallEnabled === false);
      const known = !!user && paywall && _planUserId === user.id && typeof Subscription !== 'undefined';
      planEl.textContent = known ? ` · ${Subscription.isPro() ? 'Pro' : 'Free'}` : '';
      planEl.hidden = !known;
    }
    const idEl = document.getElementById('side-menu-id');
    if (idEl) idEl.textContent = user?.email || 'Sign in';
    const logout = document.getElementById('btn-logout');
    if (logout) logout.hidden = !user;

    // Photo if there is one, else the first letter of the name, else the outline icon.
    const avatar = document.getElementById('hdr-user');
    if (avatar) {
      const url = user ? (meta.avatar_url || localStorage.getItem(Utils.KEYS.avatarUrl) || '') : '';
      const letter = () => {
        if (name) avatar.textContent = (Array.from(name)[0] || '').toUpperCase();
        else avatar.innerHTML = '<svg class="icon icon-sm" fill="none" stroke="currentColor" stroke-width="1.5"><use href="#icon-profile"/></svg>';
      };
      avatar.textContent = '';
      if (url) {
        const img = document.createElement('img');
        img.alt = '';
        // An expired or broken photo falls back to the letter, unless a newer render replaced it.
        img.onerror = () => { if (img.isConnected) letter(); };
        img.src = url;
        avatar.appendChild(img);
      } else {
        letter();
      }
    }
  }

  /* ── Scroll to top on navigation ── */
  function _initScrollToTop() {
    window.addEventListener('hashchange', () => {
      const main = document.querySelector('.app-main');
      if (main) main.scrollTo({ top: 0, behavior: 'instant' });
    });
  }

  /* ── HUD panel toggle ── */
  function _initHUD() {
    const btn   = document.getElementById('btn-hud');
    const panel = document.getElementById('app-hud-panel');

    if (btn && panel) {
      const sidebarEl = document.getElementById('app-sidebar');
      const setHUD = (on) => {
        panel.classList.toggle('open', on);
        btn.setAttribute('aria-expanded', on ? 'true' : 'false');
      };
      // The row lives in the account menu, which hides as it closes, so
      // focus moves into the panel (the current theme's swatch) on open.
      const toggleHUD = () => {
        const on = !panel.classList.contains('open');
        setHUD(on);
        if (on) (panel.querySelector('.db.active') || panel.querySelector('button, [tabindex]'))?.focus();
      };
      // Escape closes the panel and returns focus to the account button.
      panel.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        setHUD(false);
        document.getElementById('side-more-btn')?.focus();
      });
      btn.addEventListener('click', toggleHUD);
      // The sidebar collapses by many paths (overlay, outside-click, nav,
      // swipe). When it does, reset the panel so it doesn't reopen
      // pre-expanded and squeeze the project list on the next open.
      if (sidebarEl) {
        new MutationObserver(() => {
          if (!sidebarEl.classList.contains('open') && panel.classList.contains('open')) setHUD(false);
        }).observe(sidebarEl, { attributes:true, attributeFilter:['class'] });
      }

      document.addEventListener('click', e => {
        // Use contains() so inner SVG/USE targets (the logo inside the
        // button) still register as the trigger rather than an outside click.
        if (!panel.contains(e.target) && !btn.contains(e.target)) setHUD(false);
      });
    }

    // Dark/light toggle (replaces inline onclick)
    const dlBtn = document.getElementById('btn-darklight');
    if (dlBtn) dlBtn.addEventListener('click', () => Theme.toggleDarkLight());

    // Font buttons (replaces inline onclick)
    document.querySelectorAll('.fb[data-fid]').forEach(fb => {
      fb.addEventListener('click', () => Font.set(fb.dataset.fid));
    });

    // Auth modal close (replaces inline onclick)
    const authClose = document.getElementById('auth-modal-close-btn');
    if (authClose) authClose.addEventListener('click', () => NICE.closeModal('modal-auth'));
  }

  /**
   * Signs out, clears this browser's per-user chat state, and reloads. Only
   * this device signs out unless { scope: 'global' } asks to end every session
   * on the account (Settings → Sign out of all devices).
   */
  async function signOut({ scope = 'local' } = {}) {
    if (typeof SB !== 'undefined') await SB.auth.signOut({ scope });
    // Clear per-user chat state so the next visitor on this browser
    // doesn't see the previous account's prompts. The prompt panel
    // also gates load/save on auth-session presence, but wiping on
    // explicit logout closes the door before the gate runs.
    try {
      localStorage.removeItem(Utils.KEYS.aiMessages);
      localStorage.removeItem(Utils.KEYS.conversations);
      localStorage.removeItem(Utils.KEYS.activeConv);
    } catch { /* storage blocked */ }
    window.location.reload();
  }

  /* ── Auth state listener ── */
  function _initAuth() {
    const _isDevMode = location.hostname === 'localhost' || location.hostname === '127.0.0.1';

    // Ephemeral session: if "Remember me" was unchecked, sign out on new browser session
    if (localStorage.getItem(Utils.KEYS.ephemeralSession) === '1' && !sessionStorage.getItem(Utils.KEYS.ephemeralSession)) {
      localStorage.removeItem(Utils.KEYS.ephemeralSession);
      SB.auth.signOut().catch(() => {});
    }

    // Loads the signed-in account's MCP connections into State up front (the
    // Mission Composer and agents read them before Integrations is ever
    // opened) and drops them when the account changes.
    if (typeof McpBridge !== 'undefined') McpBridge.watchAccount();

    // An account with two-step sign-in stays out until its code is given
    // (TwoStep.gate). The database and the edge functions refuse its
    // password-only session anyway; this is what asks for the code.
    const twoStep = typeof TwoStep !== 'undefined';
    const hold = () => {
      if (State.get('user')) _teardownAccount();
      State.set('user', null);
    };
    if (twoStep) TwoStep.onSignOut(() => signOut().catch(() => window.location.reload()));

    SB.auth.onAuthChange((user, session, event) => {
      if (twoStep) {
        const g = TwoStep.gate(user ? session : null, event);
        if (g.hold) { hold(); return; }
        event = g.event;
      }
      State.set('user', user);
      if (user) {
        // Send the user back to where they were before signing in, if a
        // stashed return path is present. Only on a fresh sign-in event —
        // INITIAL_SESSION on page load should leave the current route
        // alone (otherwise a refresh on #/bridge would yank back to a
        // stale stash from a prior session).
        if (event === 'SIGNED_IN') {
          // Fresh sign-in lands on the Bridge Schematic by default. Only honor
          // a stashed return when it's a real content destination worth deep-
          // linking back to (a shared blueprint, a ship). Utility pages
          // (Settings / Security / Profile / Wallet / Moderation / Theme editor)
          // are a poor place to land right after signing in, so they fall back
          // to Home. (This branch only fires on an actual sign-in event;
          // INITIAL_SESSION on refresh leaves the current route alone.)
          const ret = _authPopReturn();
          const utility = /^#\/(settings|security|profile|wallet|moderation|theme-editor)\b/;
          const dest = (ret && !utility.test(ret)) ? ret : '#/';
          if (location.hash !== dest) location.hash = dest;
        }
        _migrateLocalSpaceships(user);
        if (typeof Blueprints !== 'undefined' && Blueprints.migrateGuestState) Blueprints.migrateGuestState();
        _loadTokenBalance(user);
        _loadAdminFlag(user);
        // Load subscription + auto-enable entitled models. Settings view
        // also calls this, but the app needs it up front so the prompt
        // panel's model dropdown populates with the user's paid-tier
        // models the moment they land on any view.
        if (typeof Subscription !== 'undefined' && Subscription.init) {
          Subscription.init().catch(() => {}).then(() => document.dispatchEvent(new CustomEvent('nice:subscription-change', { detail: { userId: user.id } })));
        }
        if (typeof Notify !== 'undefined') Notify.subscribePush().catch(() => {});
        // Hydrate the notification store from Supabase so the Alerts page and
        // PWA badge survive a reload (the store was previously session-only).
        if (typeof Notify !== 'undefined' && Notify.load) Notify.load(user);
        // Sync cross-device data
        if (typeof ModelIntel !== 'undefined' && ModelIntel.syncFromServer) ModelIntel.syncFromServer().catch(() => {});
        // First-run check: show setup wizard for new users with no spaceships
        _checkFirstRun(user);
      } else {
        _teardownAccount();
      }
      // Handle session expiry — prompt re-login
      if (event === 'TOKEN_REFRESHED' && !user) {
        if (typeof Notify !== 'undefined') {
          Notify.send({ title: 'Session Expired', message: 'Please sign in again to continue.', type: 'warning' });
        }
        if (typeof AuthModal !== 'undefined') AuthModal.open('Your session expired. Please sign in again.');
      }
      if (typeof AuditLog !== 'undefined') {
        AuditLog.log('auth', { description: user ? 'Signed in as ' + (user.email || 'user') : 'Signed out' });
      }
      // Onboarding module listens to the State user key and emits
      // signup_complete for fresh accounts — no direct call needed.
    });

    // Initialize onboarding funnel tracking once the auth listener is wired
    // up. Onboarding.init() subscribes to State.on('user'|'user_spaceships'|
    // 'missions') and emits once-per-user events into audit_log.
    if (typeof Onboarding !== 'undefined') Onboarding.init();

    // One-time training-data consent ask (NICE-1 Phase 0). Subscribes to
    // State.on('user') and shows an affirmative opt-in after the user settles,
    // self-guarding against stacking on the first-run setup wizard.
    if (typeof ConsentPrompt !== 'undefined') ConsentPrompt.init();

    // Check initial session
    // The stored session can be older than the account: two-step sign-in
    // may have been turned on elsewhere. Check again with the fresh user; a
    // session that cannot be read counts as one without its code.
    SB.auth.getUser().then(async user => {
      if (user && twoStep) {
        const session = await SB.auth.getSession();
        if (TwoStep.gate(Object.assign({}, session || {}, { user }), 'INITIAL_SESSION').hold) { hold(); return; }
      }
      State.set('user', user);
      if (user) { _migrateLocalSpaceships(user); _loadTokenBalance(user); _loadAdminFlag(user); }
    }).catch(() => {
      State.set('user', null);
    });
  }

  /* ── Admin Flag ──
     Calls the is_admin() RPC and attaches the boolean to the user object
     in State. The sidebar + ModerationView read it; any admin-gated UI
     should treat a missing flag as "not admin" and let the server-side
     RPC reject if someone forges the flag. */
  async function _loadAdminFlag(user) {
    if (!user || !SB.isReady()) return;
    try {
      const { data } = await SB.client.rpc('is_admin');
      const flag = data === true;
      const current = State.get('user');
      if (current && current.id === user.id) {
        State.set('user', Object.assign({}, current, { is_admin: flag }));
      }
      // Admin-only: seed the Moderation alert count so the gear dot reflects
      // the pending-review queue. Non-admins never fire this, so the count
      // stays 0 and the dot never shows.
      if (flag) _loadModerationCount();
    } catch (err) {
      // RPC missing (pre-C3.5 DBs) should not block the app — flag stays
      // undefined, admin surfaces stay hidden, non-admin UX is the default.
      console.warn('[NICE] Admin flag lookup failed:', err?.message);
    }
  }

  /* Fetch the count of community submissions awaiting moderation and stash it
     in State for the alert dot (see AlertCounts.moderation). Admin-gated by
     the caller; the RPC also rejects non-admins server-side. */
  async function _loadModerationCount() {
    try {
      const { data, error } = await SB.client.rpc('admin_list_pending_reviews');
      if (!error) State.set('moderation_pending', Array.isArray(data) ? data.length : 0);
    } catch { /* leave the count at 0 on failure */ }
  }

  /* ── Admin-only sidebar links ──
     Elements marked .admin-only are `hidden` by default. We flip them
     visible when State.user carries is_admin=true, and revert on sign-out
     or revocation. Sidebar is the only admin-only surface for v1; if more
     admin links appear the same class makes them all pick up the toggle. */
  function _initAdminSurfaces() {
    const apply = (user) => {
      const show = !!(user && user.is_admin);
      document.querySelectorAll('.admin-only').forEach(el => {
        if (show) el.removeAttribute('hidden');
        else      el.setAttribute('hidden', '');
      });
    };
    apply(State.get('user'));
    State.on('user', apply);
  }

  /* ── Token Balance ── */
  let _tokenBalanceSub = null;

  // Stops what streams for an account once it is out: notifications and
  // the token balance.
  function _teardownAccount() {
    if (typeof Notify !== 'undefined' && Notify.teardownRealtime) Notify.teardownRealtime();
    if (_tokenBalanceSub) {
      try { SB.client.removeChannel(_tokenBalanceSub); } catch { /* already gone */ }
      _tokenBalanceSub = null;
    }
    State.set('token_balance', null);
  }

  async function _loadTokenBalance(user) {
    if (!user || !SB.isReady()) return;
    try {
      const { data } = await SB.client
        .from('token_balances')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      // New free users have no row yet — the realtime subscription below
      // populates State once the webhook creates one on first subscribe.
      // UI reads `balance.pools` with optional chaining, so a missing row
      // renders the zero-state correctly without a fabricated fallback.
      // The account may have been held back for its code meanwhile.
      if ((State.get('user') || {}).id !== user.id) return;
      if (data) State.set('token_balance', data);
    } catch (err) {
      console.warn('[NICE] Failed to load token balance:', err.message);
    }

    // Subscribe to realtime balance updates (e.g. after Stripe webhook credits)
    if (!_tokenBalanceSub) {
      _tokenBalanceSub = SB.client
        .channel('token-balance')
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'token_balances',
          filter: `user_id=eq.${user.id}`,
        }, (payload) => {
          if (payload.new) State.set('token_balance', payload.new);
        })
        .subscribe();
    }
  }

  /* ── First-run onboarding: show setup wizard for new users ── */
  async function _checkFirstRun(user) {
    if (!user) return;
    // Check both the new simple flag and legacy per-user flag
    if (localStorage.getItem(Utils.KEYS.onboarded) || localStorage.getItem(Utils.KEYS.onboardedLegacy(user.id))) return;
    // Respect a session-scoped skip (Escape / failed deploy). Auth events
    // fire on every token refresh, so without this the dismissed wizard
    // remounted about once an hour and stole focus.
    if (typeof SetupWizard !== 'undefined' && SetupWizard.shouldShow && !SetupWizard.shouldShow()) return;
    // Wait a moment for the app to settle
    await new Promise(r => setTimeout(r, 1500));
    // The account may have been held back for its two-step code meanwhile.
    if ((State.get('user') || {}).id !== user.id) return;
    // Check if user has any spaceships — skip wizard if they do
    const ships = State.get('user_spaceships') || [];
    if (ships.length > 0) {
      localStorage.setItem(Utils.KEYS.onboarded, '1');
      return;
    }
    // Try loading from DB
    try {
      const dbShips = await SB.db('user_spaceships').list({ user_id: user.id, limit: 1 });
      if (dbShips && dbShips.length > 0) {
        localStorage.setItem(Utils.KEYS.onboarded, '1');
        return;
      }
    } catch { /* proceed to wizard */ }
    // No spaceships — show setup wizard
    if (typeof SetupWizard !== 'undefined' && SetupWizard.open) {
      SetupWizard.open();
    }
  }

  /* ── Migrate localStorage spaceship slots to Supabase user_spaceships ── */
  async function _migrateLocalSpaceships(user) {
    if (!user || !SB.isReady() || !SB.isOnline()) return;
    const migratedKey = Utils.KEYS.mcMigrated(user.id);
    if (localStorage.getItem(migratedKey)) return;

    const localShip = localStorage.getItem(Utils.KEYS.mcShip);
    const localSlots = (() => { try { return JSON.parse(localStorage.getItem(Utils.KEYS.mcSlots) || '{}'); } catch { return {}; } })();
    if (!localShip && !Object.keys(localSlots).length) return;

    try {
      const existing = await SB.db('user_spaceships').list({ userId: user.id });
      if (existing && existing.length) {
        // User already has DB records — skip migration
        localStorage.setItem(migratedKey, '1');
        return;
      }

      // Build slots from localStorage
      const shipId = localShip || 'class-1';
      const shipSlots = localSlots[shipId] || {};
      const slots = {};
      for (const [idx, agentId] of Object.entries(shipSlots)) {
        if (agentId) slots[idx] = agentId;
      }

      const shipName = (typeof Blueprints !== 'undefined' && Blueprints.getSpaceship(shipId))
        ? Blueprints.getSpaceship(shipId).name : `My ${Terminology.label('spaceship')}`;

      const { ship: created } = await Blueprints.findOrCreateActiveShip(shipId, () => ({
        user_id: user.id,
        name: shipName,
        blueprint_id: shipId,
        status: 'standby',
      }));
      if (created?.id && typeof ShipSlots !== 'undefined' && Object.keys(slots).length) {
        await ShipSlots.setForShip(created.id, slots);
      }

      localStorage.setItem(migratedKey, '1');
    } catch (err) {
      // Set flag even on failure to prevent retry loops
      localStorage.setItem(migratedKey, '1');
      console.warn('[NICE] Spaceship migration failed:', err.message);
    }
  }

  /* ── Register routes ── */
  function _initRoutes() {
    // Primary destinations (sidebar + mobile tab bar). Home is the NICE
    // mark. Space is the workspace (a card per model, the prompt goes to the
    // selected cards), Ship is where finished work goes out, and Blueprints
    // opens the Bridge's Blueprints tab until it gets its own view.
    Router.on('/', NiceChatView);                    // NICE: start a chat
    Router.on('/project/:id', NiceChatView);         // A NICE project: its chats, start one in it
    Router.on('/chat/:id', NiceChatView);            // One NICE chat
    Router.on('/blueprints/home', HomeView);         // Blueprints: what needs you, your spaceships
    Router.on('/space', ChatView);
    Router.on('/code', CodeView);                    // Code: one agent on a folder (desktop app)
    Router.on('/ship', OutboxView);                  // Results waiting for review, and approved work
    // Old routes that now live on the hub page: titled like it, then forwarded.
    const _bridgeRedirect = (hash) => ({ get title() { return Terminology.label('bridge'); }, render: () => { location.hash = hash; } });
    Router.on('/blueprints', { ...BlueprintsView, title: 'Blueprints' });  // the Bridge's Blueprints tab, titled for the nav
    // Their old names, so bookmarks and links in old notifications still land.
    const renamed = (from, to, title) => Router.on(from, { title, render: () => {
      const hash = window.location.hash;
      const q = hash.includes('?') ? hash.slice(hash.indexOf('?')) : '';
      location.replace('#' + to + q);
    } });
    renamed('/chat', '/space', 'Space');
    renamed('/outbox', '/ship', 'Ship');
    renamed('/library', '/blueprints', 'Blueprints');
    Router.on('/crew', CrewView);                    // One spaceship's crew as cards
    Router.on('/bridge', BlueprintsView);            // Bridge
    Router.on('/dock', _bridgeRedirect('#/bridge?tab=schematic'));

    // Bridge sub-routes
    Router.on('/bridge/agents', BlueprintsView);
    Router.on('/bridge/agents/new', AgentBuilderView);
    Router.on('/bridge/agents/:id', AgentDetailView);
    Router.on('/bridge/spaceships', BlueprintsView);
    Router.on('/bridge/spaceships/new', SpaceshipBuilderView);
    Router.on('/bridge/spaceships/:id', SpaceshipDetailView);

    // Legacy redirects → bridge
    Router.on('/blueprints/agents', { title: 'Blueprints', render: () => { location.replace('#/blueprints?tab=agent'); } });
    Router.on('/blueprints/agents/new', AgentBuilderView);
    Router.on('/blueprints/spaceships', { title: 'Blueprints', render: () => { location.replace('#/blueprints?tab=spaceship'); } });
    Router.on('/agents', _bridgeRedirect('#/bridge?tab=agent'));
    Router.on('/agents/new', AgentBuilderView);
    Router.on('/agents/:id', AgentDetailView);
    Router.on('/spaceships', _bridgeRedirect('#/bridge?tab=spaceship'));
    Router.on('/spaceships/new', SpaceshipBuilderView);
    Router.on('/spaceships/:id', SpaceshipDetailView);
    Router.on('/log', _bridgeRedirect('#/bridge?tab=operations&sub=log'));
    Router.on('/missions', _bridgeRedirect('#/bridge?tab=missions'));
    // `/missions/new` must register BEFORE `/missions/:id` — Router iterates
    // in order and the :id pattern would otherwise swallow the literal.
    if (typeof MissionComposerView !== 'undefined') Router.on('/missions/new', MissionComposerView);
    if (typeof MissionDetailView !== 'undefined') Router.on('/missions/:id', MissionDetailView);
    Router.on('/analytics', _bridgeRedirect('#/bridge?tab=operations'));
    Router.on('/cost', _bridgeRedirect('#/bridge?tab=operations'));
    Router.on('/board', _bridgeRedirect('#/'));
    // Workflows are no longer a first-class primitive — DAGs live inside
    // missions.plan. Redirect any bookmarked /workflows URL to the Bridge.
    Router.on('/workflows', _bridgeRedirect('#/bridge'));

    // Ecosystem routes (kept)
    Router.on('/connectors', _bridgeRedirect('#/bridge'));
    Router.on('/integrations', { title: 'Connections', render: () => { location.replace('#/connections?tab=integrations'); } });
    Router.on('/connections', ConnectionsView);
    Router.on('/vault', { title: 'Models', render: () => { location.replace('#/connections?tab=models'); } });
    Router.on('/security', SecurityView);
    if (typeof ModerationView !== 'undefined') Router.on('/moderation', ModerationView);
    Router.on('/profile', ProfileView);
    if (typeof AlertsView !== 'undefined') Router.on('/alerts', AlertsView);
    Router.on('/settings', SettingsView);
    Router.on('/wallet', WalletView);
    Router.on('/theme-editor', ThemeCreatorView);
    Router.on('/theme-creator', ThemeCreatorView);
    Router.on('/workflows/:id', _bridgeRedirect('#/bridge'));
    if (typeof ShipLogView !== 'undefined') Router.on('/ship-log', ShipLogView);
    if (typeof SharedReportView !== 'undefined') Router.on('/share/:id', SharedReportView);
    Router.on('/docs', DocsView);                    // Documentation ("Get help" in the account menu)
    // Legacy #/marketplace route → unified Blueprints browse, Community-filtered.
    // Marketplace is no longer a separate surface — community blueprints live
    // alongside the seeded catalog in the Agents sub-tab, discriminated by a
    // COMMUNITY badge and filterable via the Source pill.
    Router.on('/marketplace', { render: () => { location.hash = '#/bridge?tab=agent&source=community'; }, title: 'Community Blueprints' });
  }

  /* ── Modal helpers ── */
  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.add('open');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    _focusTrapCleanup = _trapFocus(modal);
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.remove('open');
    if (_focusTrapCleanup) { _focusTrapCleanup(); _focusTrapCleanup = null; }
  }

  /* ── Service Worker ── */
  /* ── PWA Install Prompt — suppressed, users install via browser menu ── */
  let _deferredInstallPrompt = null;
  function _initPWAInstall() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      _deferredInstallPrompt = e;
    });

    window.addEventListener('appinstalled', () => {
      _deferredInstallPrompt = null;
      if (typeof Notify !== 'undefined') Notify.send({ title: 'La Forge installed', message: 'La Forge is on this device.', type: 'success' });
    });
  }

  // SW update prompt state. A new SW now WAITS instead of stealing control
  // (see sw.js) — we surface a sticky "Reload" toast and only reload once the
  // user accepts, so a deploy never swaps assets under a running session.
  let _updatePrompted = false;
  let _updateAccepted = false;

  // A top banner rather than a toast: the prompt stays up until answered, and
  // a floating toast covered the newest chat message for that whole time.
  function _promptSWUpdate(worker) {
    if (!worker || _updatePrompted) return;
    _updatePrompted = true;
    const banner = document.createElement('div');
    banner.id = 'update-banner';
    banner.className = 'app-banner update-banner';
    banner.setAttribute('role', 'status');
    banner.innerHTML = '<span>A new version of La Forge is ready.</span>'
      + '<button type="button" class="btn btn-xs btn-primary update-banner-reload">Reload</button>'
      + '<button type="button" class="update-banner-dismiss" aria-label="Dismiss">&times;</button>';
    banner.querySelector('.update-banner-reload').addEventListener('click', () => {
      _updateAccepted = true;
      worker.postMessage({ type: 'SKIP_WAITING' });
    });
    banner.querySelector('.update-banner-dismiss').addEventListener('click', () => _removeBanner('update-banner'));
    _bannerStack().append(banner);
    _updateBannerHeight();
  }

  function _registerSW() {
    if (!('serviceWorker' in navigator)) return;
    // The desktop app serves NICE from its own files; there is nothing to cache.
    if (window.NiceDesktop && window.NiceDesktop.isDesktop) return;

    // Reload exactly once, and only for a user-accepted update — never on the
    // first-install controller claim (which also fires controllerchange).
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!_updateAccepted) return;
      _updateAccepted = false; // guard against a reload loop
      window.location.reload();
    });

    navigator.serviceWorker.register('./sw.js')
      .then(async (reg) => {
        // Register periodic sync (12h interval)
        if ('periodicSync' in reg) {
          try {
            await reg.periodicSync.register('nice-sync', { minInterval: 12 * 60 * 60 * 1000 });
          } catch (e) { /* periodic sync not supported or permission denied */ }
        }

        // An update may already be waiting from a previous visit.
        if (reg.waiting && navigator.serviceWorker.controller) _promptSWUpdate(reg.waiting);

        // A new SW finishing install while a controller is active = an update.
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              _promptSWUpdate(installing);
            }
          });
        });

        // Listen for SW messages
        navigator.serviceWorker.addEventListener('message', (e) => {
          if (e.data?.type === 'SYNC_READY' && typeof Notify !== 'undefined') {
            Notify.send({ title: 'Back Online', message: 'Connection restored. Data synced.', type: 'system' });
          }
        });
      })
      .catch(err => {
        console.warn('SW registration failed:', err);
      });
  }

  /* ── localStorage migration (ATM → NICE) ── */
  function _migrateStorage() {
    const migrations = [
      ['atm-settings', Utils.KEYS.settings],
      ['atm-budget', Utils.KEYS.budget],
    ];
    migrations.forEach(([oldKey, newKey]) => {
      if (!localStorage.getItem(newKey) && localStorage.getItem(oldKey)) {
        localStorage.setItem(newKey, localStorage.getItem(oldKey));
        localStorage.removeItem(oldKey);
      }
    });

    // Retired model ids: rewrite enabled-model keys to their canonical
    // replacements so every consumer of enabled_models sees current ids
    // without per-consumer aliasing. First shipped for grok-4-1-fast ->
    // grok-4-3 and llama-4-scout -> gpt-oss-120b (both retired upstream
    // 2026). The rewrite itself lives in LLMConfig.canonicalizeEnabledMap.
    try {
      const raw = localStorage.getItem(Utils.KEYS.enabledModels);
      if (raw && typeof LLMConfig !== 'undefined') {
        const { changed, map } = LLMConfig.canonicalizeEnabledMap(JSON.parse(raw));
        if (changed) localStorage.setItem(Utils.KEYS.enabledModels, JSON.stringify(map));
      }
    } catch (_) { /* malformed JSON: leave it, boot proceeds on defaults */ }
  }

  /* ── Realtime Presence ── */
  let _presenceChannel = null;

  function _initPresence() {
    const user = State.get('user');
    if (!user?.id || typeof SB === 'undefined' || !SB.client) return;

    try {
      const displayName = user.user_metadata?.display_name || user.email?.split('@')[0] || Terminology.label('guest');
      _presenceChannel = SB.client.channel('nice-presence', {
        config: { presence: { key: user.id } },
      });

      _presenceChannel
        .on('presence', { event: 'sync' }, () => {
          const state = _presenceChannel.presenceState();
          const users = Object.values(state).flat();
          State.set('onlineUsers', users);
          _updatePresenceUI(users);
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await _presenceChannel.track({
              user_id: user.id,
              display_name: displayName,
              current_view: Router.path(),
              online_at: new Date().toISOString(),
            });
          }
        });

      // Update presence on route change
      window.addEventListener('hashchange', () => {
        if (_presenceChannel) {
          _presenceChannel.track({
            user_id: user.id,
            display_name: displayName,
            current_view: Router.path(),
            online_at: new Date().toISOString(),
          }).catch(() => {});
        }
      });
    } catch (e) {
      console.warn('[NICE] Presence init failed:', e);
    }
  }

  function _updatePresenceUI(users) {
    const el = document.getElementById('sidebar-presence');
    if (!el) return;
    const currentUser = State.get('user');
    const others = users.filter(u => u.user_id !== currentUser?.id);
    const count = users.length;

    const avatarHTML = others.slice(0, 5).map(u => {
      const initials = (u.display_name || 'U').slice(0, 2).toUpperCase();
      const viewLabel = (u.current_view || '/').replace(/^\//, '') || 'Home';
      return `<span class="presence-avatar" title="${u.display_name || 'User'} viewing ${viewLabel}" style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:var(--accent);color:var(--bg);font-size:.6rem;font-weight:700;cursor:default">${initials}</span>`;
    }).join('');

    el.innerHTML = `
      <div class="presence-indicator">
        <span class="presence-dot"></span>
        <span class="presence-count">${count} online</span>
        ${others.length ? `<div class="presence-avatars" style="display:flex;gap:2px;margin-left:6px">${avatarHTML}${others.length > 5 ? `<span class="presence-avatar presence-more" style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:var(--border);color:var(--text-muted);font-size:.55rem;font-weight:600">+${others.length - 5}</span>` : ''}</div>` : ''}
      </div>`;
  }

  /* ── Idle session timeout ── */
  let _idleTimer = null;
  let _warningTimer = null;
  const IDLE_WARN_MS  = 30 * 60 * 1000; // 30 minutes
  const IDLE_LOGOUT_MS = 5 * 60 * 1000; // 5 more minutes after warning

  function _initIdleTimeout() {
    const events = ['click', 'keypress', 'scroll', 'mousemove', 'touchstart'];

    function resetIdle() {
      if (_idleTimer) clearTimeout(_idleTimer);
      if (_warningTimer) clearTimeout(_warningTimer);
      _dismissIdleWarning();

      _idleTimer = setTimeout(() => {
        _showIdleWarning();
        _warningTimer = setTimeout(() => {
          _dismissIdleWarning();
          if (typeof SB !== 'undefined') {
            SB.auth.signOut().catch(() => {});
          }
          State.set('user', null);
          window.location.hash = '#/profile';
          if (typeof Notify !== 'undefined') {
            Notify.send({ title: 'Session Expired', message: 'You were signed out due to inactivity.', type: 'system' });
          }
        }, IDLE_LOGOUT_MS);
      }, IDLE_WARN_MS);
    }

    events.forEach(evt => document.addEventListener(evt, resetIdle, { passive: true }));
    resetIdle();
  }

  function _showIdleWarning() {
    if (document.getElementById('idle-warning-modal')) return;
    const overlay = document.createElement('div');
    overlay.id = 'idle-warning-modal';
    overlay.className = 'modal-overlay open';
    overlay.setAttribute('role', 'dialog');
    overlay.innerHTML = `
      <div class="modal-box" style="max-width:400px;text-align:center;">
        <div class="modal-hdr"><h3 class="modal-title">Session Expiring</h3></div>
        <div class="modal-body">
          <p style="margin-bottom:16px;">Your session will expire in 5 minutes due to inactivity.</p>
          <button class="btn btn-primary btn-sm" id="idle-dismiss-btn">I'm still here</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    document.getElementById('idle-dismiss-btn')?.addEventListener('click', () => {
      _dismissIdleWarning();
    });
  }

  function _dismissIdleWarning() {
    const modal = document.getElementById('idle-warning-modal');
    if (modal) modal.remove();
  }

  /* ── Global error handlers ── */
  let _errorQueue = [];
  let _errorFlushTimer = null;

  function _logErrorToDb(entry) {
    _errorQueue.push(entry);
    if (!_errorFlushTimer) {
      _errorFlushTimer = setTimeout(_flushErrors, 2000);
    }
  }

  async function _flushErrors() {
    _errorFlushTimer = null;
    if (!_errorQueue.length) return;
    const batch = _errorQueue.splice(0, 10);
    if (typeof SB === 'undefined' || !SB.isReady()) return;
    const user = typeof State !== 'undefined' ? State.get('user') : null;
    for (const e of batch) {
      try {
        await SB.db('error_log').create({
          user_id: user ? user.id : null,
          message: (e.message || '').slice(0, 500),
          source: (e.source || '').slice(0, 200),
          line: e.line || null,
          col: e.col || null,
          stack: (e.stack || '').slice(0, 2000),
          url: location.href.slice(0, 200),
          user_agent: navigator.userAgent.slice(0, 200),
        });
      } catch { /* don't recurse on error logging failures */ }
    }
  }

  function _initErrorHandlers() {
    window.onerror = function(msg, src, line, col, err) {
      const message = err?.message || (typeof msg === 'string' ? msg : 'Unknown error');
      // Benign browser noise, not an application error: every load fired it
      // (our own guest-banner ResizeObserver) and users saw a red System
      // Error toast as their first impression. Never log, never toast.
      if (/ResizeObserver loop/i.test(message)) return true;
      const location = src ? ` at ${src}:${line}:${col}` : '';
      console.error(`[NICE] Error: ${message}${location}`);
      // Log to DB
      _logErrorToDb({ message, source: src, line, col, stack: err?.stack });
      // Suppress Supabase/network errors from notification spam
      if (/supabase|fetch|network|CORS|ERR_/i.test(message)) return false;
      if (typeof Notify !== 'undefined') {
        Notify.send({ title: 'System Error', message: message.slice(0, 80), type: 'system' });
      }
      return false;
    };

    window.addEventListener('unhandledrejection', (e) => {
      const reason = e.reason;
      const message = reason?.message || (typeof reason === 'string' ? reason : 'Unhandled async error');
      console.error(`[NICE] Unhandled rejection: ${message}`);
      // Log to DB
      _logErrorToDb({ message, stack: reason?.stack, source: 'unhandledrejection' });
      // Suppress Supabase/network errors from notification spam
      if (/supabase|fetch|network|CORS|ERR_|Failed to fetch/i.test(message)) return;
      if (typeof Notify !== 'undefined') {
        Notify.send({ title: 'Async Error', message: message.slice(0, 80), type: 'system' });
      }
    });
  }

  /* ── Focus trapping for modals ── */
  let _focusTrapCleanup = null;

  function _trapFocus(modal) {
    const focusable = modal.querySelectorAll('a,button,input,select,textarea,[tabindex]:not([tabindex="-1"])');
    if (!focusable.length) return () => {};
    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    function handler(e) {
      if (e.key !== 'Tab') return;
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    modal.addEventListener('keydown', handler);
    first.focus();
    return () => modal.removeEventListener('keydown', handler);
  }

  /* ── Sidebar drag & drop reordering ── */
  let _draggedNavLink = null;

  function _applySidebarOrder() {
    const saved = localStorage.getItem(Utils.KEYS.sidebarOrder);
    if (!saved) return;
    try {
      const order = JSON.parse(saved);
      const container = document.getElementById('nav-group-main-items');
      if (!container) return;
      const links = Array.from(container.querySelectorAll('.side-link'));
      const map = {};
      links.forEach(l => { map[l.dataset.view] = l; });
      order.forEach(id => { if (map[id]) container.appendChild(map[id]); });
    } catch(e) { /* ignore */ }
  }

  function _saveSidebarOrder() {
    const container = document.getElementById('nav-group-main-items');
    if (!container) return;
    const order = Array.from(container.querySelectorAll('.side-link')).map(l => l.dataset.view);
    localStorage.setItem(Utils.KEYS.sidebarOrder, JSON.stringify(order));
  }

  function _initSidebarDnD() {
    const container = document.getElementById('nav-group-main-items');
    if (!container || window.innerWidth <= 768) return;

    _applySidebarOrder();

    container.querySelectorAll('.side-link').forEach(link => {
      link.setAttribute('draggable', 'true');

      link.addEventListener('dragstart', (e) => {
        _draggedNavLink = link;
        link.classList.add('side-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', link.dataset.view);
      });

      link.addEventListener('dragend', () => {
        link.classList.remove('side-dragging');
        container.querySelectorAll('.side-link').forEach(l => l.classList.remove('side-drag-over'));
        _draggedNavLink = null;
      });

      link.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (_draggedNavLink && _draggedNavLink !== link) {
          link.classList.add('side-drag-over');
        }
      });

      link.addEventListener('dragleave', () => {
        link.classList.remove('side-drag-over');
      });

      link.addEventListener('drop', (e) => {
        e.preventDefault();
        link.classList.remove('side-drag-over');
        if (_draggedNavLink && _draggedNavLink !== link) {
          const children = Array.from(container.querySelectorAll('.side-link'));
          const dragIdx = children.indexOf(_draggedNavLink);
          const dropIdx = children.indexOf(link);
          if (dragIdx < dropIdx) {
            container.insertBefore(_draggedNavLink, link.nextSibling);
          } else {
            container.insertBefore(_draggedNavLink, link);
          }
          _saveSidebarOrder();
        }
      });
    });
  }

  /* ── Sidebar keyboard navigation ── */
  function _initSidebarKeyboard() {
    const links = Array.from(document.querySelectorAll('.side-link'));
    links.forEach((link, i) => {
      link.setAttribute('tabindex', '0');
      link.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); links[(i + 1) % links.length].focus(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); links[(i - 1 + links.length) % links.length].focus(); }
      });
    });
  }

  /* ── UTM / referral capture ── */
  function _captureUTM() {
    const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref'];
    // The referral link puts ?ref= after the hash (#/?ref=...), so merge the
    // hash query with the search string; hash wins on conflict.
    const params = Object.assign({}, Router.query(), Router.hashQuery());
    const captured = {};
    keys.forEach(k => { if (params[k]) captured[k] = params[k]; });
    if (!Object.keys(captured).length) return;

    // First-touch: never overwrite
    if (!localStorage.getItem(Utils.KEYS.utmFirst)) {
      localStorage.setItem(Utils.KEYS.utmFirst, JSON.stringify(captured));
    }
    // Last-touch: always overwrite
    localStorage.setItem(Utils.KEYS.utmLast, JSON.stringify(captured));
  }

  /* ── Step 50: Pull-to-refresh ── */
  function _initPullToRefresh() {
    const main = document.querySelector('.app-main');
    if (!main || !('ontouchstart' in window)) return;

    let _startY = 0;
    let _pulling = false;
    let _indicator = null;

    // Create indicator element
    _indicator = document.createElement('div');
    _indicator.className = 'pull-refresh-indicator';
    _indicator.textContent = '↻';
    main.style.position = 'relative';
    main.appendChild(_indicator);

    main.addEventListener('touchstart', (e) => {
      if (main.scrollTop <= 0) {
        _startY = e.touches[0].clientY;
        _pulling = true;
      }
    }, { passive: true });

    main.addEventListener('touchmove', (e) => {
      if (!_pulling) return;
      const deltaY = e.touches[0].clientY - _startY;
      if (deltaY > 20 && main.scrollTop <= 0) {
        _indicator.classList.add('visible');
      }
      if (deltaY > 60) {
        _indicator.classList.add('refreshing');
      }
    }, { passive: true });

    main.addEventListener('touchend', () => {
      if (!_pulling) return;
      _pulling = false;
      if (_indicator.classList.contains('refreshing')) {
        // Reload current view
        const hash = location.hash || '#/';
        if (typeof Router !== 'undefined') Router.navigate(hash);
        _announce('Page refreshed');
      }
      setTimeout(() => {
        _indicator.classList.remove('visible', 'refreshing');
      }, 300);
    }, { passive: true });
  }

  /* ── Step 56: Screen reader announcements ── */
  function _announce(message) {
    const el = document.getElementById('sr-announcer');
    if (!el) return;
    el.textContent = '';
    // Force re-announcement by clearing first
    requestAnimationFrame(() => { el.textContent = message; });
  }

  /* ── Guest / Demo mode ── */
  function _initGuestMode() {
    const params = new URLSearchParams(window.location.search);
    const isDemo = params.get('demo') === '1';
    const user = State.get('user');

    if (isDemo || !user) {
      State.set('guestMode', true);
      _showGuestBanner();
    } else {
      State.set('guestMode', false);
    }

    // Repaint the banner's theme-aware copy when the active theme swaps.
    // Dispatched by Theme.set; no-op if the banner isn't mounted.
    document.addEventListener('nice:theme-change', () => {
      if (document.getElementById('guest-banner')) _showGuestBanner();
    });
  }

  /* ── Top banners ──
     The sign-in and update banners stack in one fixed strip (#app-banners)
     above the app. Its height is measured and exposed as --app-banner-height
     on <html>; the sidebar, mobile bar, and app-main all offset from it, so a
     banner never covers the page. */
  function _updateBannerHeight() {
    const stack = document.getElementById('app-banners');
    if (!stack) return;
    document.documentElement.style.setProperty('--app-banner-height', stack.offsetHeight + 'px');
  }

  function _bannerStack() {
    let stack = document.getElementById('app-banners');
    if (stack) return stack;
    stack = document.createElement('div');
    stack.id = 'app-banners';
    stack.className = 'app-banners';
    document.body.prepend(stack);
    if (window.ResizeObserver) {
      stack._resizeObserver = new ResizeObserver(_updateBannerHeight);
      stack._resizeObserver.observe(stack);
    } else {
      window.addEventListener('resize', _updateBannerHeight);
    }
    return stack;
  }

  function _removeBanner(id) {
    const banner = document.getElementById(id);
    if (banner) banner.remove();
    const stack = document.getElementById('app-banners');
    if (!stack) return;
    if (stack.children.length) {
      _updateBannerHeight();
      return;
    }
    if (stack._resizeObserver) stack._resizeObserver.disconnect();
    else window.removeEventListener('resize', _updateBannerHeight);
    stack.remove();
    document.documentElement.style.removeProperty('--app-banner-height');
  }

  function _guestBannerHTML() {
    const missionsLower = Terminology.label('mission', { plural: true, lowercase: true });
    // The legal links keep a privacy link visible on the homepage for signed-out
    // visitors, which Google's OAuth verification requires.
    return `Browse freely &mdash; <a href="#/profile" class="guest-banner-link">Sign in</a> to ${Terminology.pick('activate', 'deploy')} agents and run ${missionsLower}.`
      + ` <span class="guest-banner-legal"><a href="https://nicespaceship.com/privacy" target="_blank" rel="noopener">Privacy</a> · <a href="https://nicespaceship.com/terms" target="_blank" rel="noopener">Terms</a></span>`;
  }

  function _showGuestBanner() {
    const existing = document.getElementById('guest-banner');
    if (existing) {
      // Theme may have just changed — refresh the copy so the noun (mission
      // vs. assignment) tracks the active theme.
      existing.innerHTML = _guestBannerHTML();
      return;
    }
    const banner = document.createElement('div');
    banner.id = 'guest-banner';
    banner.className = 'app-banner guest-banner';
    banner.innerHTML = _guestBannerHTML();
    // The sign-in banner always sits first, above an update banner.
    _bannerStack().prepend(banner);
    // Capture the user's current route before navigating to #/profile so the
    // post-sign-in flow can drop them back where they were. Stashes in
    // sessionStorage so the value survives the OAuth round-trip too.
    banner.addEventListener('click', (e) => {
      if (e.target.closest('.guest-banner-link')) _authStashReturn();
    });
    _updateBannerHeight();
  }

  /* ── Auth return-path stash ──
     After sign-in (any method) we want to send the user back to the route
     they were browsing, not to the default #/ chat view. Stash captures the
     current hash on every sign-in entry point (guest banner click, OAuth
     button click in either AuthModal or ProfileView). Pop runs in the
     SIGNED_IN handler and restores the stashed route. Skip stashing if
     the user is already on #/ or #/profile so we don't loop. */
  function _authStashReturn() {
    try {
      const h = location.hash;
      if (h && h !== '#/' && !h.startsWith('#/profile')) {
        sessionStorage.setItem('nice-auth-return', h);
      } else {
        sessionStorage.removeItem('nice-auth-return');
      }
    } catch {}
  }
  function _authPopReturn() {
    try {
      const h = sessionStorage.getItem('nice-auth-return');
      if (h) sessionStorage.removeItem('nice-auth-return');
      return h;
    } catch { return null; }
  }
  // Expose to AuthModal + ProfileView so OAuth handlers can stash before
  // signInWithOAuth kicks off the redirect, and so the inline profile form
  // can pop the stash directly after a synchronous email/password success.
  window._authStashReturn = _authStashReturn;
  window._authPopReturn = _authPopReturn;

  function _hideGuestBanner() {
    _removeBanner('guest-banner');
  }

  /** Check if a write operation is allowed (blocks in guest mode) */
  function guardWrite(action) {
    if (State.get('guestMode')) {
      if (typeof Notify !== 'undefined') {
        Notify.send({ title: 'Sign in required', message: 'Sign in to ' + (action || 'save changes') + '.', type: 'system' });
      }
      return false;
    }
    return true;
  }

  /* Seed State.enabled_models synchronously at boot so consumers that
     resolve models early (llm-config's capability-downgrade guard,
     mission-runner, the prompt-panel dropdown) never observe `undefined`
     during the async window before Subscription.init() lands. Reads the
     user's saved toggles from localStorage; if absent, falls back to the
     free-only default via the TokenConfig SSOT. Subscription.init() still
     runs later and *widens* this additively as entitlements resolve, so a
     paid user's premium models light up once their subscription loads.
     Decouples first-paint model access from the subscription module. */
  function _hydrateEnabledModels() {
    if (typeof State === 'undefined') return;
    if (State.get('enabled_models')) return; // already seeded this session
    let enabled = null;
    try {
      const saved = localStorage.getItem(Utils.KEYS.enabledModels);
      if (saved) enabled = JSON.parse(saved);
    } catch { /* ignore corrupt JSON — fall through to default */ }
    if (!enabled || typeof enabled !== 'object') {
      enabled = (typeof TokenConfig !== 'undefined' && TokenConfig.defaultEnabledModels)
        ? TokenConfig.defaultEnabledModels()
        : {};
    }
    State.set('enabled_models', enabled);
  }

  /* ── Init ── */
  function init() {
    _initErrorHandlers();
    // The Mac desktop app draws its window buttons over the page's top-left
    // corner, and its header rows move the window (app.css).
    if (window.NiceDesktop && window.NiceDesktop.isDesktop && window.NiceDesktop.platform === 'darwin') {
      document.documentElement.classList.add('desktop-mac');
    }
    _migrateStorage();
    _hydrateEnabledModels();
    _captureUTM();
    Theme.init();
    Font.init();
    if (typeof Skin !== 'undefined') Skin.init();
    if (typeof ThemeCreatorView !== 'undefined' && ThemeCreatorView.restoreSaved) ThemeCreatorView.restoreSaved();
    // Restore high contrast mode (Step 54)
    if (localStorage.getItem(Utils.KEYS.highContrast) === '1') {
      document.documentElement.setAttribute('data-contrast', 'high');
    }
    if (typeof ChatStore !== 'undefined') ChatStore.init();
    _initSidebar();
    _initSidebarDnD();
    _initSidebarKeyboard();
    _initScrollToTop();
    _initHUD();
    _initAuth();
    _initAdminSurfaces();
    _initRoutes();
    _registerSW();
    _initPWAInstall();
    Notify.init();

    // Register navigation/UI verbs on the command bus before the palette
    // projects them (command bus Phase 2). Runs at bootstrap because
    // tool-registry.js loads after nav-commands.js.
    if (typeof NavCommands !== 'undefined') NavCommands.init();

    // Initialize command palette and keyboard shortcuts
    if (typeof CommandPalette !== 'undefined') CommandPalette.init();
    if (typeof Keyboard !== 'undefined') Keyboard.init();

    // Header user info
    _updateHeaderUser();
    State.on('user', _updateHeaderUser);
    document.addEventListener('nice:theme-change', _updateHeaderUser);

    // Role vocabulary (SSOT for role → required capability tags).
    // Boots from `public.roles`; SEED fallback already populated
    // synchronously inside the module so sync getters never see null.
    if (typeof Roles !== 'undefined') Roles.init();

    // Blueprint store (loads seeds immediately, fetches DB in background)
    if (typeof Blueprints !== 'undefined') Blueprints.init();
    // The sidebar's spaceship list resolves catalog activations through the
    // store, so draw it again once the seeds are in.
    _renderSidebarShips();

    // Ship-themed auto-switching
    _initShipThemeWatcher();

    // Floating prompt panel (route-aware)
    if (typeof PromptPanel !== 'undefined') {
      PromptPanel.init();
      PromptPanel.syncRoute();
      window.addEventListener('hashchange', () => {
        PromptPanel.syncRoute();
      });
    }
    if (typeof PreviewPanel !== 'undefined') PreviewPanel.init();

    // Start router. A fresh launch lands on Home (#/), which shows what
    // needs the user and their spaceships.
    const appView = document.getElementById('app-view');
    Router.init(appView);

    // Activity feed
    if (typeof ActivityFeed !== 'undefined') ActivityFeed.init();

    // Quick Notes panel
    if (typeof QuickNotes !== 'undefined') QuickNotes.init();

    // Favorites / Bookmarks
    if (typeof Favorites !== 'undefined') Favorites.init();

    // Realtime presence
    _initPresence();

    // Idle session timeout
    _initIdleTimeout();

    _initOutboxSync();

    // Sidebar alert indicators — live aggregate of the Bridge + Settings dots
    _updateAlertIndicators();
    ['agents', 'missions', 'spaceships', 'content-queue', 'mcp_connections',
     'token_balance', 'moderation_pending', 'compliance_open']
      .forEach(k => State.on(k, _updateAlertIndicators));

    // Re-render current view when skin changes
    State.on('skin', () => {
      const hash = window.location.hash || '#/';
      if (typeof Router !== 'undefined') Router.navigate(hash);
    });

    // Offline queue (Step 52)
    if (typeof OfflineQueue !== 'undefined') OfflineQueue.init();

    // Pull-to-refresh (Step 50)
    _initPullToRefresh();

    // Nav highlighting (.active + aria-current) is owned by Router._updateNav.
    window.addEventListener('hashchange', () => {
      // Screen reader announce view change (Step 56)
      const title = document.getElementById('app-page-title');
      if (title) _announce('Navigated to ' + title.textContent);
    });

    // Announce notification count changes for screen readers (Step 56). The
    // visual bell is gone (history lives in the Log tab now); Notify toasts +
    // the PWA app badge still surface new notifications.
    State.on('notifications', (notifs) => {
      const unread = (notifs || []).filter(n => !n.read).length;
      if (unread > 0) _announce(unread + ' new notification' + (unread !== 1 ? 's' : ''));
    });

    // Guest/demo mode (after auth init has set user)
    setTimeout(_initGuestMode, 500);
    State.on('user', (user) => {
      if (user) {
        State.set('guestMode', false);
        _hideGuestBanner();
      }
    });
  }

  // Home reads the review queue, so load it at sign-in (not only when the
  // Ship page opens) and keep it live. One load per user;
  // signing out clears it.
  let _queueUserId = null;
  function _initOutboxSync() {
    if (typeof ContentQueue === 'undefined') return;
    State.on('user', (user) => {
      const id = (user && user.id) || null;
      if (id === _queueUserId) return;
      _queueUserId = id;
      if (id) { ContentQueue.load(); ContentQueue.watch(); }
      else { ContentQueue.unwatch(); State.set('content-queue', []); }
    });
  }

  // One rule (item dot when count > 0; a parent shows the sum), all sourced
  // from the AlertCounts SSOT:
  //   • The spaceships section and the Crew tab get a dot. The Bridge tabs
  //     render their own per-tab dots (blueprints.js); the review count
  //     shows on Home.
  //   • The Settings popover items (integrations/wallet/security/moderation)
  //     each show their own dot; the gear aggregates them, but only while the
  //     popover is closed — once open, the per-item dots are visible and the
  //     gear dot would be redundant.
  function _updateAlertIndicators() {
    if (typeof AlertCounts === 'undefined') return;
    // The spaceships section and the Crew tab show a dot for crew trouble
    // or failed runs.
    const crew = AlertCounts.count('schematic') + AlertCounts.count('missions');
    _setDot('tab-crew-alert-dot', crew);
    document.querySelectorAll('#side-ships .side-ship').forEach(a => {
      const dot = a.querySelector('.side-ship-dot');
      if (dot) dot.hidden = !(AlertCounts.forShip(a.dataset.ship) > 0);
    });

    _setDot('alert-dot-integrations', AlertCounts.count('integrations'));
    _setDot('alert-dot-wallet',       AlertCounts.count('wallet'));
    _setDot('alert-dot-security',     AlertCounts.count('security'));
    _setDot('alert-dot-moderation',   AlertCounts.count('moderation'));
    const popoverOpen = document.getElementById('side-popover')?.classList.contains('open');
    _setDot('gear-alert-dot', popoverOpen ? 0 : AlertCounts.sum('settings'));
  }

  function _setDot(id, count) {
    const el = document.getElementById(id);
    if (el) el.hidden = !(count > 0);
  }

  return { init, openModal, closeModal, guardWrite, signOut, newChat: _newConversation, _trapFocus };
})();

/* ── Boot ── */
document.addEventListener('DOMContentLoaded', NICE.init);
