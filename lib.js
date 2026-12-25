// Shared by the background worker, the on-page clock, the popup and the dashboard.
// No network code anywhere in this project: everything lives in chrome.storage.local.
(function (root) {
  const SITES = [
    { key: 'youtube.com', name: 'YouTube' },
    { key: 'instagram.com', name: 'Instagram' },
    { key: 'tiktok.com', name: 'TikTok' },
    { key: 'x.com', name: 'X', hosts: ['twitter.com'] },
    { key: 'facebook.com', name: 'Facebook' },
    { key: 'reddit.com', name: 'Reddit' },
    { key: 'threads.com', name: 'Threads', hosts: ['threads.net'] },
    { key: 'bsky.app', name: 'Bluesky' },
    { key: 'pinterest.com', name: 'Pinterest' },
    { key: 'twitch.tv', name: 'Twitch' },
    { key: 'linkedin.com', name: 'LinkedIn' }
  ];

  const DEFAULTS = {
    setupDone: false,
    birth: null, // 'YYYY-MM-DD'
    expectedAge: 80,
    showLife: true,
    limitMin: 45,
    askOnOpen: true,
    waitSec: 3,
    corner: 'bottom-left',
    skipMessages: true,
    sitesOff: ['linkedin.com'],
    custom: [], // domains the user added
    instead: [], // things they would rather do
    snoozeUntil: 0
  };

  const SESSION_GAP = 15 * 60 * 1000; // away this long = a new visit
  const RELIGHT_MIN = 10;
  const DAY = 86400000;
  const WAKING_HOURS = 16;

  // Talking to people isn't scrolling.
  const MESSAGE_PATHS = {
    'x.com': /^\/(messages|i\/chat)(\/|$)/,
    'instagram.com': /^\/direct(\/|$)/,
    'facebook.com': /^\/messages(\/|$)/,
    'reddit.com': /^\/(message|chat)(\/|$)/,
    'linkedin.com': /^\/messaging(\/|$)/,
    'bsky.app': /^\/messages(\/|$)/,
    'tiktok.com': /^\/messages(\/|$)/
  };

  const on = (host, domain) => host === domain || host.endsWith('.' + domain);

  function siteFor(host, settings) {
    host = host.toLowerCase();
    // A domain the user added wins if it is more specific than a built-in one.
    const added = settings.custom.filter(d => on(host, d)).sort((a, b) => b.length - a.length)[0];
    if (added) return { key: added, name: added };
    const s = SITES.find(s => [s.key, ...(s.hosts || [])].some(d => on(host, d)));
    return s && !settings.sitesOff.includes(s.key) ? s : null;
  }

  const siteName = key => (SITES.find(s => s.key === key) || { name: key }).name;

  const isMessages = (key, path) => !!(MESSAGE_PATHS[key] && MESSAGE_PATHS[key].test(path));

  // The day turns over at 4 am, so scrolling past midnight can't light a fresh candle.
  function dayKey(ms) {
    const d = new Date(ms);
    d.setHours(d.getHours() - 4);
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }

  // n day keys ending today, oldest first (stepping at noon avoids clock-change bugs)
  function lastDays(ms, n) {
    const [y, m, d] = dayKey(ms).split('-').map(Number);
    return Array.from({ length: n }, (_, i) => dayKey(new Date(y, m - 1, d - (n - 1 - i), 12).getTime()));
  }

  const emptyDay = () => ({ sites: {}, px: 0, opens: 0, leaves: 0, extra: 0 });
  const total = day => (day ? Object.values(day.sites).reduce((a, b) => a + b, 0) : 0);

  // What the page should be showing right now. Pure, so it can be tested.
  function decide({ settings, day, session, now }) {
    if (settings.snoozeUntil > now) return 'off';
    if (total(day) >= settings.limitMin * 60 + (day ? day.extra : 0)) return 'out';
    if (!settings.askOnOpen) return 'run';
    if (!session || now - session.last > SESSION_GAP) return 'open';
    if (session.used >= session.planned) return 'checkin';
    return 'run';
  }

  function deathDate(settings) {
    if (!settings.birth) return null;
    const [y, m, d] = settings.birth.split('-').map(Number);
    return new Date(y + Number(settings.expectedAge), m - 1, d).getTime();
  }

  // Average seconds a day. Finished days only once there are any: today is always unfinished.
  function pace(days, now) {
    const keys = Object.keys(days).sort();
    const today = dayKey(now);
    const finished = lastDays(now, 8).slice(0, 7).filter(k => keys.length && k >= keys[0]);
    if (!finished.length) return { sec: total(days[today]), basis: 'today' };
    return { sec: finished.reduce((a, k) => a + total(days[k]), 0) / finished.length, basis: finished.length };
  }

  // What a daily habit costs over the rest of a life, measured in days spent awake.
  function lifeCost(secPerDay, death, now) {
    const daysLeft = Math.max(0, (death - now) / DAY);
    const wakingDays = (secPerDay * daysLeft) / (WAKING_HOURS * 3600);
    return { daysLeft, wakingDays, years: wakingDays / 365.25 };
  }

  const plural = (n, w) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;

  function mins(sec) {
    const m = Math.floor(sec / 60);
    if (sec > 0 && m < 1) return 'under 1 min';
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  }

  function clock(sec) {
    const p = n => String(n).padStart(2, '0');
    const h = Math.floor(sec / 3600);
    return (h ? `${h}:${p(Math.floor(sec / 60) % 60)}` : Math.floor(sec / 60)) + ':' + p(Math.floor(sec) % 60);
  }

  function countdown(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const p = n => String(n).padStart(2, '0');
    return `${plural(Math.floor(s / 86400), 'day')} ${p(Math.floor(s / 3600) % 24)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
  }

  function span(wakingDays) {
    if (wakingDays >= 365.25) return `${(wakingDays / 365.25).toFixed(1)} years`;
    if (wakingDays >= 60) return plural(Math.round(wakingDays / 30.44), 'month');
    return plural(Math.round(wakingDays), 'day');
  }

  // CSS defines an inch as 96 px, so this is an estimate of real screen distance.
  const metres = px => (px / 96) * 0.0254;
  const distance = px => {
    const m = metres(px);
    return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
  };

  const ordinal = n => {
    const t = n % 100;
    return n + (t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  };

  // 'https://www.Example.com/feed' -> 'example.com'
  function cleanDomain(text) {
    try {
      const host = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : 'https://' + text.trim()).hostname.replace(/^www\./, '');
      return /^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(host) ? host : null;
    } catch { return null; }
  }

  // DOM built node by node: strict sites such as YouTube reject HTML strings.
  const SVG_TAGS = new Set(['svg', 'path', 'rect', 'ellipse', 'line', 'g']);
  function el(tag, props = {}, ...kids) {
    const node = SVG_TAGS.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...kids.flat().filter(k => k != null && k !== false));
    return node;
  }

  // A candle clock: height is what is left of today's allowance, and each groove is a quarter of it.
  // ghost: the faint outline of the whole candle, so you can see what has burned.
  function candle(left, { w = 60, h = 200, lit = true, ghost = false, smoke = true } = {}) {
    left = Math.max(0, Math.min(1, left));
    const flame = w * 0.95, foot = w * 0.16, stub = w * 0.14;
    const full = h - flame - foot;
    const tall = stub + left * (full - stub);
    const x = w * 0.2, bw = w * 0.6, base = h - foot, top = base - tall, r = w * 0.09, cx = w / 2;
    const drip = Math.min(tall * 0.6, w * 0.55);
    const grooves = [0.25, 0.5, 0.75].filter(q => q < left - 0.03).map(q => {
      const y = base - stub - q * (full - stub);
      return el('line', { x1: x, x2: x + bw, y1: y, y2: y, class: 'groove', 'stroke-width': Math.max(1, w * 0.03) });
    });
    const gt = base - full;
    return el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: 'candle', 'aria-hidden': 'true' },
      el('ellipse', { cx, cy: base, rx: w * (0.36 + 0.13 * (1 - left)), ry: foot * 0.8, class: 'pool' }),
      ghost && left < 0.97 && el('path', { class: 'ghost', d: `M${x} ${base} V${gt + r} Q${x} ${gt} ${x + r} ${gt} H${x + bw - r} Q${x + bw} ${gt} ${x + bw} ${gt + r} V${base} Z` }),
      el('path', { class: 'wax', d: `M${x} ${base} V${top + r} Q${x} ${top} ${x + r} ${top} Q${cx} ${top + r * 1.3} ${x + bw - r} ${top} Q${x + bw} ${top} ${x + bw} ${top + r} V${base} Q${cx} ${base + foot * 0.7} ${x} ${base} Z` }),
      ...grooves,
      el('path', { class: 'drip', d: `M${x + bw * 0.62} ${top + r * 0.5} V${top + drip} a${bw * 0.1} ${bw * 0.1} 0 0 0 ${bw * 0.2} 0 V${top + r * 0.4} Z` }),
      el('line', { x1: cx, x2: cx, y1: top + r, y2: top - w * 0.14, class: 'wick', 'stroke-width': Math.max(1.2, w * 0.045) }),
      lit
        ? el('g', { class: 'flame' },
          el('path', { class: 'outer', d: `M${cx} ${top - w * 0.9} C${cx + w * 0.34} ${top - w * 0.45} ${cx + w * 0.24} ${top - w * 0.08} ${cx} ${top - w * 0.08} C${cx - w * 0.24} ${top - w * 0.08} ${cx - w * 0.3} ${top - w * 0.45} ${cx} ${top - w * 0.9} Z` }),
          el('path', { class: 'inner', d: `M${cx} ${top - w * 0.52} C${cx + w * 0.15} ${top - w * 0.3} ${cx + w * 0.11} ${top - w * 0.1} ${cx} ${top - w * 0.1} C${cx - w * 0.11} ${top - w * 0.1} ${cx - w * 0.14} ${top - w * 0.3} ${cx} ${top - w * 0.52} Z` }))
        : smoke && el('path', { class: 'smoke', fill: 'none', 'stroke-width': Math.max(1, w * 0.03), d: `M${cx} ${top - w * 0.18} c${w * 0.16} ${-w * 0.16} ${-w * 0.16} ${-w * 0.26} 0 ${-w * 0.42} s${-w * 0.02} ${-w * 0.2} ${w * 0.04} ${-w * 0.26}` })
    );
  }

  // A candle that lights the room around it. The light shrinks as the candle does, and goes out with it.
  function lamp(left, { w, h, lit = true, ...rest }) {
    const box = el('div', { class: 'lamp' });
    if (lit) {
      const l = Math.max(0, Math.min(1, left));
      const stub = w * 0.14, full = h - w * 0.95 - w * 0.16;
      const glow = el('div', { class: 'glow' });
      const size = w * (5 + 7 * l);
      glow.style.width = glow.style.height = `${size}px`;
      glow.style.left = `${(w - size) / 2}px`;
      glow.style.top = `${h - w * 0.16 - stub - l * (full - stub) - w * 0.45 - size / 2}px`;
      box.append(glow);
    }
    box.append(candle(left, { w, h, lit, ...rest }));
    return box;
  }

  // The one staged moment: watch the wax you just spent melt away.
  function melt(slot, from, to, opts) {
    const draw = (left, lit) => slot.replaceChildren(lamp(left, { ...opts, lit }));
    if (from - to < 0.005 || matchMedia('(prefers-reduced-motion:reduce)').matches) return draw(to, opts.lit);
    const wait = 350, time = 1700;
    let start = null;
    draw(from, true);
    requestAnimationFrame(function step(now) {
      start ??= now;
      if (!slot.isConnected) return;
      const t = Math.min(1, Math.max(0, now - start - wait) / time);
      if (t === 1) return draw(to, opts.lit);
      const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
      if (t) draw(from + (to - from) * eased, true);
      requestAnimationFrame(step);
    });
  }

  const CANDLE_CSS = `
    .lamp{position:relative}.lamp .candle{position:relative}
    .glow{position:absolute;pointer-events:none;border-radius:50%;background:radial-gradient(closest-side,rgba(234,208,185,.34),rgba(196,154,122,.17) 32%,rgba(138,98,72,.07) 62%,transparent)}
    .candle{display:block;overflow:visible}
    .ghost{fill:none;stroke:#8a6248;stroke-width:1.5;opacity:.75}
    .wax{fill:#c49a7a}.drip{fill:#ead0b9}.pool{fill:#8a6248}
    .groove{stroke:#8a6248}.wick{stroke:#a08d7d;stroke-linecap:round}
    .outer{fill:#ead0b9}.inner{fill:#ffffff}.smoke{stroke:#a08d7d;stroke-linecap:round}
    .flame{transform-box:fill-box;transform-origin:50% 100%;animation:flicker 2.6s ease-in-out infinite}
    @keyframes flicker{0%,100%{transform:scale(1) rotate(0)}30%{transform:scale(.96,1.05) rotate(-1.5deg)}60%{transform:scale(1.03,.95) rotate(1.5deg)}}
    @media (prefers-reduced-motion:reduce){.flame{animation:none}}`;

  async function load() {
    const got = await chrome.storage.local.get(['settings', 'days', 'sessions']);
    return { settings: { ...DEFAULTS, ...got.settings }, days: got.days || {}, sessions: got.sessions || {} };
  }

  async function saveSettings(patch) {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...DEFAULTS, ...settings, ...patch } });
  }

  const Brief = {
    SITES, DEFAULTS, SESSION_GAP, RELIGHT_MIN, DAY, WAKING_HOURS, CANDLE_CSS,
    siteFor, siteName, isMessages, dayKey, lastDays, emptyDay, total, decide, deathDate, pace, lifeCost,
    plural, mins, clock, countdown, span, distance, ordinal, cleanDomain, el, candle, lamp, melt, load, saveSettings
  };
  root.Brief = Brief;
  if (typeof module !== 'undefined') module.exports = Brief;
})(globalThis);
