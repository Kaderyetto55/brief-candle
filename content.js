// Runs on each site you chose: counts time you are really there, shows the candle, and asks before you sink in.
(async () => {
  const { el } = Brief;
  const HOST_ID = 'brief-candle-clock';
  globalThis.briefCandleStop?.(); // never run twice on one page
  document.getElementById(HOST_ID)?.remove(); // left over from an older version of the extension

  let { settings, days, sessions } = await Brief.load();
  let pending = [], inflight = null, px = 0, pxInflight = 0;
  let lastInput = Date.now(), lastTick = Date.now();
  let screen = null, dialog = null, open = false, ended = false, chosen = false;

  const site = () => Brief.siteFor(location.hostname, settings);
  const today = () => days[Brief.dayKey(Date.now())];
  const uncounted = () => pending.length + (inflight ? inflight.seconds.length : 0);
  const usedToday = () => Brief.total(today()) + uncounted();

  // ---------- drawing surface, sealed off from the page's own styles ----------
  const host = el('div', { id: HOST_ID });
  const shadow = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(Brief.CANDLE_CSS + CSS_TEXT());
  shadow.adoptedStyleSheets = [sheet];
  const chip = el('div', { class: 'chip', hidden: true });
  shadow.append(chip);
  const attach = () => { if (!host.isConnected && document.documentElement) document.documentElement.append(host); };
  attach();
  for (const [name, data] of [['Brief Slab', CANDLE_FONTS.slab], ['Brief Sans', CANDLE_FONTS.sans]]) {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    new FontFace(name, bytes.buffer, { weight: '1 900' }).load().then(f => document.fonts.add(f), () => {});
  }

  // ---------- talking to the background worker ----------
  async function send(msg) {
    if (!chrome.runtime?.id) { stop(); return null; } // extension was updated or removed
    try { return await chrome.runtime.sendMessage(msg); } catch { return null; }
  }

  async function flush() {
    const s = site();
    if (inflight || !s || (!pending.length && !px)) return;
    inflight = { id: crypto.randomUUID(), seconds: pending };
    pxInflight = px;
    pending = []; px = 0;
    const res = await send({ type: 'flush', site: s.key, seconds: inflight.seconds, px: Math.round(pxInflight), id: inflight.id });
    if (inflight) {
      if (!res?.ok) { pending = inflight.seconds.concat(pending); px += pxInflight; }
      inflight = null;
    }
  }

  const onStorage = (ch, area) => {
    if (area !== 'local') return;
    // Drop our unsaved seconds in the same moment the saved total arrives, so the number never jumps.
    if (inflight && ch.lastFlush?.newValue === inflight.id) inflight = null;
    if (ch.days) days = ch.days.newValue || {};
    if (ch.sessions) sessions = ch.sessions.newValue || {};
    if (ch.settings) settings = { ...Brief.DEFAULTS, ...ch.settings.newValue };
    render();
  };
  chrome.storage.onChanged.addListener(onStorage);

  // ---------- are you really here? ----------
  const touched = () => { lastInput = Date.now(); };
  const INPUTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'];
  INPUTS.forEach(t => addEventListener(t, touched, { capture: true, passive: true }));

  const tops = new WeakMap();
  const onScroll = e => {
    const t = e.target === document ? document.scrollingElement : e.target;
    if (!t || t.scrollTop === undefined) return;
    const was = tops.get(t) ?? 0;
    tops.set(t, t.scrollTop);
    const moved = Math.abs(t.scrollTop - was);
    if (!screen && moved < 4000 && document.hasFocus()) px += moved; // bigger jumps are the page, not your thumb
  };
  addEventListener('scroll', onScroll, { capture: true, passive: true });

  function present() {
    if (document.visibilityState !== 'visible') return false;
    const playing = [...document.querySelectorAll('video,audio')].filter(m => !m.paused && !m.ended && m.readyState > 2);
    if (document.hasFocus()) return Date.now() - lastInput < 60000 || playing.length > 0;
    return playing.some(m => !m.muted && m.volume > 0); // watching beside another window
  }

  function tick() {
    if (!chrome.runtime?.id) return stop();
    attach();
    const now = Date.now();
    const s = site();
    const elapsed = Math.floor(now / 1000) - Math.floor(lastTick / 1000);
    lastTick = now;
    const counts = s && !screen && settings.snoozeUntil <= now && !(settings.skipMessages && Brief.isMessages(s.key, location.pathname));
    // elapsed > 3 means the computer slept or the tab was frozen
    if (counts && elapsed > 0 && elapsed <= 3 && present()) {
      for (let i = elapsed - 1; i >= 0; i--) pending.push(Math.floor(now / 1000) - i);
    }
    if (pending.length >= 5) flush();
    render();
  }

  // ---------- what to show ----------
  function render() {
    if (ended) return;
    const s = site();
    const now = Date.now();
    const quiet = !s || settings.snoozeUntil > now || (settings.skipMessages && Brief.isMessages(s.key, location.pathname));
    let want = null;
    if (!quiet) {
      const saved = sessions[s.key];
      const live = saved && { ...saved, used: saved.used + uncounted() };
      const day = { ...(today() || Brief.emptyDay()) };
      day.sites = { ...day.sites, [s.key]: (day.sites[s.key] || 0) + uncounted() };
      const d = Brief.decide({ settings, day, session: live, now });
      want = ['open', 'checkin', 'out'].includes(d) ? d : null;
    }
    if (want !== screen) {
      if (!want) hideScreen();
      else if (document.visibilityState === 'visible') showScreen(want, s);
    }
    drawChip(quiet || screen ? null : s);
  }

  let chipParts = null, chipKey = '';
  function drawChip(s) {
    chip.hidden = !s;
    if (!s) return;
    const now = Date.now();
    const used = usedToday(), limit = settings.limitMin * 60;
    const lit = used < limit + (today()?.extra || 0);
    const death = settings.showLife && Brief.deathDate(settings);
    const life = death && death > now;
    const left = Math.round((1 - used / limit) * 50) / 50;
    const key = [open, life, left, lit, settings.corner, settings.askOnOpen].join();
    if (key !== chipKey) { // rebuild only when something structural changes, so the flame keeps burning smoothly
      chipKey = key;
      const p = (chipParts = { time: el('span', { class: 'time' }), life: el('span', { class: 'life' }), visit: el('p'), dist: el('p') });
      const hadFocus = shadow.activeElement?.classList.contains('face');
      const face = el('button', { class: 'face', 'aria-expanded': String(open), 'aria-label': 'Brief Candle: time on feeds today', onclick: () => { open = !open; render(); } },
        Brief.candle(left, { w: 26, h: 58, lit }),
        el('span', { class: 'words' }, el('span', { class: 'row' }, p.time, ` of ${settings.limitMin} min`), life && p.life));
      chip.className = `chip ${settings.corner}`;
      chip.replaceChildren(face, ...(open ? [el('div', { class: 'more' }, p.visit, p.dist,
        el('button', { class: 'leave', onclick: () => leave(site(), false) }, 'Close this tab'),
        el('button', { class: 'quiet', onclick: () => send({ type: 'dashboard' }) }, 'Open my week'))] : []));
      if (hadFocus) face.focus();
    }
    chipParts.time.textContent = Brief.clock(used);
    // Quiet until you open it: a clock ticking in the corner would itself be a distraction.
    chipParts.life.textContent = !life ? '' : open ? `${Brief.countdown(death - now)} of life left` : `${Brief.plural(Math.floor((death - now) / Brief.DAY), 'day')} of life left`;
    const v = sessions[s.key];
    chipParts.visit.textContent = settings.askOnOpen && v ? `This visit: ${Brief.clock(v.used + uncounted())} of ${v.planned / 60} min` : '';
    chipParts.dist.textContent = `Scrolled today: ${Brief.distance((today()?.px || 0) + px)}`;
  }

  // ---------- the pause ----------
  function showScreen(kind, s) {
    screen = kind; chosen = false;
    flush();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    hush();
    const day = today() || Brief.emptyDay();
    const used = usedToday(), limit = settings.limitMin * 60;
    const leftSec = Math.max(0, limit + day.extra - used);
    const visit = kind === 'open' || (kind === 'out' && !(sessions[s.key] && Date.now() - sessions[s.key].last < Brief.SESSION_GAP));

    const go = (minutes, relight) => {
      if (chosen) return;
      chosen = true;
      send({ type: 'start', site: s.key, minutes, visit, relight }).then(r => { if (!r?.ok) chosen = false; });
    };
    const title = {
      open: day.opens ? `${Brief.ordinal(day.opens + 1)} visit today` : `Opening ${s.name}`,
      checkin: `${Brief.plural((sessions[s.key]?.planned || 0) / 60, 'minute')}, gone`,
      out: 'Your candle is out'
    }[kind];
    const about = {
      open: used ? `You have ${Brief.mins(leftSec)} of candle left today.` : `Today’s candle is whole: ${settings.limitMin} minutes.`,
      checkin: `That’s the time you gave ${s.name}. You have ${Brief.mins(leftSec)} of candle left today.`,
      out: `You’ve spent ${Brief.mins(used)} on feeds. A new candle is lit at 4 am.`
    }[kind];
    const idea = settings.instead[Math.floor(Math.random() * settings.instead.length)]; // undefined when the list is empty

    const choices = kind === 'out'
      ? [holdButton(`Hold to relight for ${Brief.RELIGHT_MIN} min`, () => go(Brief.RELIGHT_MIN, true))]
      : (kind === 'open' ? [5, 10, 20] : [5, 10]).map(m => el('button', { class: 'choice', onclick: () => go(m) }, kind === 'open' ? `${m} min` : `${m} more min`));
    const wait = kind === 'out' ? 0 : settings.waitSec;
    if (wait) {
      choices.forEach(b => { b.disabled = true; });
      setTimeout(() => choices.forEach(b => { b.disabled = false; }), wait * 1000);
    }

    // At a check-in, start from where the candle stood when this visit began.
    const scene = el('div', { class: 'scene' });
    const spent = kind === 'open' ? 0 : (sessions[s.key]?.used || 0) + uncounted();
    const left = Math.max(0, 1 - used / limit);

    dialog = el('dialog', { 'aria-labelledby': 't' },
      el('div', { class: 'room' }, scene),
      el('div', { class: 'say' },
        el('h1', { id: 't' }, title),
        el('p', { class: 'about' }, about),
        lifeLine(),
        idea && el('p', { class: 'idea' }, 'You said you’d rather: ', el('strong', {}, idea)),
        el('button', { class: 'leave big', autofocus: true, onclick: () => { if (!chosen) { chosen = true; leave(s, visit); } } }, kind === 'open' ? 'Never mind, close it' : 'I’m done, close it'),
        el('div', { class: 'choices', role: 'group', 'aria-label': 'Stay for' },
          kind !== 'out' && el('span', {}, kind === 'open' ? 'Stay for' : 'Or'), ...choices)));
    dialog.style.setProperty('--wait', `${wait}s`);
    dialog.addEventListener('cancel', e => e.preventDefault());
    const mine = dialog;
    dialog.addEventListener('close', () => { if (screen && dialog === mine && mine.isConnected) mine.showModal(); });
    shadow.querySelector('dialog')?.remove();
    shadow.append(dialog);
    dialog.showModal();
    Brief.melt(scene, Math.min(1, left + spent / limit), left, { w: 220, h: Math.max(480, innerHeight * 0.92), lit: kind !== 'out', ghost: true });
  }

  function lifeLine() {
    const now = Date.now();
    const death = settings.showLife && Brief.deathDate(settings);
    if (!death || death <= now) return null;
    const p = Brief.pace(days, now);
    const cost = Brief.lifeCost(p.sec, death, now);
    const days_ = Brief.plural(Math.floor(cost.daysLeft), 'day');
    return el('p', { class: 'mortal' }, cost.wakingDays < 1
      ? `About ${days_} of life left.`
      : `About ${days_} of life left. ${p.basis === 'today' ? 'If every day went like today' : 'At your recent pace'}, feeds take ${Brief.span(cost.wakingDays)} of your waking time.`);
  }

  function holdButton(label, done) {
    let timer = null;
    const b = el('button', { class: 'choice hold' }, el('span', {}, label));
    const start = () => { if (!timer) { b.classList.add('held'); timer = setTimeout(done, 5000); } };
    const cancel = () => { clearTimeout(timer); timer = null; b.classList.remove('held'); };
    b.addEventListener('pointerdown', start);
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(t => b.addEventListener(t, cancel));
    b.addEventListener('hold-key', e => (e.detail ? start() : cancel()));
    return b;
  }

  function hideScreen() {
    screen = null;
    const d = dialog;
    dialog = null;
    d?.close();
    d?.remove();
    lastInput = Date.now();
  }

  const leave = (s, visit) => { flush().then(() => send({ type: 'leave', site: s.key, visit })); };

  // While the pause is up, sound stops and the site's keyboard shortcuts don't fire.
  const hush = () => document.querySelectorAll('video,audio').forEach(m => m.pause());
  const onPlay = e => { if (screen) e.target.pause(); };
  addEventListener('play', onPlay, true);
  const onKey = e => {
    if (!screen) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') e.preventDefault();
    const f = shadow.activeElement;
    if (f?.classList.contains('hold') && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      f.dispatchEvent(new CustomEvent('hold-key', { detail: e.type === 'keydown' }));
    }
  };
  ['keydown', 'keyup', 'keypress'].forEach(t => addEventListener(t, onKey, true));

  const onVisible = () => { if (document.visibilityState === 'hidden') flush(); else render(); };
  document.addEventListener('visibilitychange', onVisible);
  addEventListener('pagehide', flush);

  const timer = setInterval(tick, 1000);
  function stop() {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    screen = null;
    host.remove();
    INPUTS.forEach(t => removeEventListener(t, touched, { capture: true }));
    removeEventListener('scroll', onScroll, { capture: true });
    removeEventListener('play', onPlay, true);
    ['keydown', 'keyup', 'keypress'].forEach(t => removeEventListener(t, onKey, true));
    document.removeEventListener('visibilitychange', onVisible);
    removeEventListener('pagehide', flush);
  }
  globalThis.briefCandleStop = stop;
  render();

  function CSS_TEXT() {
    return `
    :host{all:initial!important}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:left}
    :focus-visible{outline:3px solid #ead0b9;outline-offset:3px}
    .chip{position:fixed;z-index:2147483647;color:#f1e9e1;background:#0c0a08;font:500 13px/1.35 'Brief Sans',system-ui,sans-serif;border:1px solid #8a6248;width:max-content;max-width:270px}
    .bottom-left{left:16px;bottom:16px}.bottom-right{right:16px;bottom:16px}
    .top-left{left:16px;top:72px}.top-right{right:16px;top:72px}
    .face{display:flex;align-items:flex-end;gap:10px;padding:8px 14px 8px 10px;width:100%}
    .words{display:grid;padding-bottom:3px}
    .time{font:650 21px/1.2 'Brief Slab',Georgia,serif;font-variant-numeric:tabular-nums}
    .life{font-size:12px;color:#a08d7d;font-variant-numeric:tabular-nums}
    .more{padding:10px 14px 14px;border-top:1px solid #2b221b;display:grid;gap:4px}
    .more p{margin:0}.more p:empty{display:none}
    .leave{background:#c49a7a;color:#000;font-weight:650;padding:9px 14px;margin-top:8px;text-align:center}
    .leave:hover{background:#ead0b9}
    .quiet{padding:7px 0 0;text-align:center;text-decoration:underline;text-underline-offset:3px}
    dialog{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;border:0;padding:0;background:#000;color:#f1e9e1;font:400 18px/1.5 'Brief Sans',system-ui,sans-serif;overflow:auto;overscroll-behavior:contain}
    dialog[open]{display:grid}
    .room{position:fixed;inset:0;overflow:hidden;pointer-events:none}
    .scene{position:absolute;bottom:0;left:calc(23vw - 110px)}
    dialog::backdrop{background:#000}
    .say{position:relative;align-self:center;margin-left:44vw;padding:40px 5vw 40px 0}
    h1{font:700 clamp(44px,min(7.6vw,14vh),128px)/.98 'Brief Slab',Georgia,serif;letter-spacing:-.03em;font-variant-ligatures:none;margin:0 0 28px;text-wrap:balance;overflow-wrap:anywhere}
    .say p{margin:0 0 10px;max-width:52ch}.about{font-size:21px}
    .mortal{color:#a08d7d}
    .idea strong{color:#ead0b9;font-weight:600}
    .leave.big{font-size:20px;padding:16px 28px;margin:30px 0 30px}
    .choices{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
    .choices span:first-child{margin-right:4px}
    .choice{border:1px solid #8a6248;padding:10px 18px;position:relative;overflow:hidden;user-select:none;touch-action:none}
    .choice:hover:enabled{background:#2b221b}
    .choice:disabled{cursor:default;color:#a08d7d}
    .choice:disabled::after{content:'';position:absolute;left:0;bottom:0;height:3px;width:100%;background:#c49a7a;transform-origin:0 0;animation:fill var(--wait) linear both}
    .hold::before{content:'';position:absolute;inset:0;background:#8a6248;transform:scaleX(0);transform-origin:0 0}
    .hold.held::before{transform:scaleX(1);transition:transform 5s linear}
    .hold span{position:relative}
    @keyframes fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
    @media (max-width:760px){.scene{display:none}.say{margin-left:0;padding:40px 24px}}`;
  }
})();
