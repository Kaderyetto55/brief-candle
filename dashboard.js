const $ = id => document.getElementById(id);
const { el } = Brief;
document.head.append(Object.assign(document.createElement('style'), { textContent: Brief.CANDLE_CSS }));
let state, played = false;

function shelf() {
  const { settings, days } = state, now = Date.now();
  const limit = settings.limitMin * 60;
  const first = Object.keys(days).sort()[0] || Brief.dayKey(now);
  const keys = Brief.lastDays(now, 7);
  $('shelf').replaceChildren(...keys.map((k, i) => {
    const today = i === 6, tracked = k >= first;
    const day = days[k] || Brief.emptyDay(), used = Brief.total(day);
    const [y, m, d] = k.split('-').map(Number);
    const name = today ? 'Today' : new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short' });
    const look = { w: 84, h: 330, lit: today && used < limit + day.extra, ghost: true, smoke: today };
    const svg = el('div', { class: 'slot' }, (today ? Brief.lamp : Brief.candle)(1 - used / limit, look));
    if (!tracked) svg.style.visibility = 'hidden';
    if (today && !played && settings.setupDone) { played = true; requestAnimationFrame(() => Brief.melt(svg, 1, Math.max(0, 1 - used / limit), look)); }
    return el('li', { class: today ? 'now' : null }, svg,
      el('div', { class: 'day' }, el('b', {}, name), el('span', { class: tracked && used ? (used <= limit ? 'good' : 'bad') : null }, tracked ? (used ? Brief.mins(used) : '0 min') : 'No data')));
  }));
  const day = days[Brief.dayKey(now)] || Brief.emptyDay(), used = Brief.total(day);
  $('head').textContent = used >= limit ? 'Your candle is out' : `${Brief.mins(limit - used)} left`;
  const past = keys.slice(0, 6).filter(k => k >= first);
  const kept = past.filter(k => Brief.total(days[k]) <= limit).length;
  $('sub').textContent = past.length
    ? `You kept within ${settings.limitMin} minutes on ${kept} of the last ${Brief.plural(past.length, 'day')}. Taller means less time on feeds.`
    : `Your allowance is ${settings.limitMin} minutes a day. Each finished day will stay on this shelf.`;
}

function today() {
  const day = state.days[Brief.dayKey(Date.now())] || Brief.emptyDay();
  const rows = Object.entries(day.sites).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
  $('none').hidden = rows.length > 0;
  // Each site picks up where the last one stopped, so the rows together are one day's candle.
  const used = Brief.total(day), limit = state.settings.limitMin * 60, scale = Math.max(used, limit);
  const row = (name, from, sec, kind) => {
    const bar = el('i', { class: kind });
    bar.style.marginLeft = `${(from / scale) * 100}%`;
    bar.style.width = `${(sec / scale) * 100}%`;
    return el('li', { class: kind }, el('span', {}, name), el('div', {}, bar), el('span', {}, Brief.mins(sec)));
  };
  let at = 0;
  $('sites').replaceChildren(...rows.map(([k, s]) => { const li = row(Brief.siteName(k), at, s, null); at += s; return li; }),
    ...(!rows.length ? [] : used < limit ? [row('Not burned', used, limit - used, 'whole')] : used > limit ? [row('Past your limit', limit, used - limit, 'past')] : []));
  const facts = [['Times you closed it instead', day.leaves], ['Visits', day.opens], ['Distance scrolled, roughly', Brief.distance(day.px)]];
  $('facts').replaceChildren(...facts.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, String(v)))));
}

function life() {
  const { settings, days } = state, now = Date.now();
  const death = Brief.deathDate(settings);
  $('lifeBox').hidden = !settings.setupDone || !settings.showLife || !death;
  if ($('lifeBox').hidden) return;
  if (death <= now) {
    $('lifeHead').textContent = 'You’ve outlived your estimate';
    $('lifeSub').textContent = 'Raise the age you expect to reach in Settings to bring this view back.';
    $('weeks').hidden = true;
    return;
  }
  $('weeks').hidden = false;
  const p = Brief.pace(days, now), cost = Brief.lifeCost(p.sec, death, now), goal = Brief.lifeCost(settings.limitMin * 60, death, now);
  $('lifeHead').textContent = cost.wakingDays < 1 ? `About ${Brief.plural(Math.floor(cost.daysLeft / 7), 'week')} left, none lost to feeds yet`
    : `Feeds are on course to take ${Brief.span(cost.wakingDays)}`;
  const basis = p.basis === 'today' ? 'if every day went like today' : `at ${Brief.mins(p.sec)} a day, your average over the last ${p.basis === 1 ? 'full day' : p.basis + ' full days'}`;
  const gain = cost.wakingDays - goal.wakingDays;
  $('lifeSub').textContent = cost.wakingDays < 1 ? 'This fills in as you browse.'
    : `That’s waking time, ${basis}. ` + (gain > 1 ? `Keeping to ${settings.limitMin} minutes would give ${Brief.span(gain)} of it back.` : `You’re within your ${settings.limitMin}-minute allowance.`);

  const birth = new Date(settings.birth + 'T00:00').getTime();
  const years = Number(settings.expectedAge), cells = years * 52;
  const lived = Math.floor(((now - birth) / (death - birth)) * cells);
  const lost = Math.round(cost.wakingDays / 7);
  const c = $('weeks'), dpr = devicePixelRatio || 1, W = c.clientWidth;
  // Two columns when there is room, so a whole life fits on one screen.
  const cols = W > 1500 ? 4 : W > 700 ? 2 : 1, gutter = 32, step = (W - gutter * (cols - 1)) / cols / 52, rows = Math.ceil(years / cols);
  const H = rows * step;
  c.style.height = H + 'px'; c.width = W * dpr; c.height = H * dpr;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  for (let i = 0; i < cells; i++) {
    const yr = Math.floor(i / 52), col = Math.floor(yr / rows);
    g.fillStyle = i < lived ? '#8a6248' : i >= cells - lost ? '#e2675c' : '#ead0b9';
    g.fillRect(col * (52 * step + gutter) + (i % 52) * step, (yr % rows) * step, step * 0.76, step * 0.76);
  }
  c.setAttribute('aria-label', `${lived} weeks lived, ${cells - lived} ahead, of which about ${lost} would go to feeds at this pace.`);
}

function fill(form) {
  for (const f of form.elements) {
    if (!(f.name in state.settings) || f === document.activeElement) continue;
    const v = state.settings[f.name];
    if (f.type === 'checkbox') f.checked = v;
    else f.value = Array.isArray(v) ? v.join('\n') : v ?? '';
  }
}

function read(f) {
  if (f.type === 'checkbox') return f.checked;
  if (f.type === 'number') return Number(f.value);
  if (f.name === 'instead') return f.value.split('\n').map(s => s.trim()).filter(Boolean);
  return f.value || null;
}

function siteChecks() {
  const { settings } = state;
  $('siteChecks').replaceChildren(
    ...Brief.SITES.map(s => {
      const box = el('input', { type: 'checkbox', onchange: () => {
        const off = new Set(state.settings.sitesOff);
        box.checked ? off.delete(s.key) : off.add(s.key);
        Brief.saveSettings({ sitesOff: [...off] });
      } });
      box.checked = !settings.sitesOff.includes(s.key);
      return el('label', { class: 'check' }, box, s.name);
    }),
    ...settings.custom.map(d => el('label', { class: 'check' }, d,
      el('button', { type: 'button', class: 'link', 'aria-label': `Remove ${d}`, onclick: () => removeSite(d) }, 'Remove'))));
}

async function removeSite(d) {
  await Brief.saveSettings({ custom: state.settings.custom.filter(x => x !== d) });
  await chrome.runtime.sendMessage({ type: 'customSites' });
  await chrome.permissions.remove({ origins: [`*://*.${d}/*`] }).catch(() => {});
}

$('addSite').onsubmit = async e => {
  e.preventDefault();
  const input = e.target.domain, d = Brief.cleanDomain(input.value), msg = $('addMsg');
  if (!d) return void (msg.textContent = 'That doesn’t look like a site address. Try something like example.com.');
  if (Brief.SITES.some(s => s.key === d || s.hosts?.includes(d))) return void (msg.textContent = `${Brief.siteName(d)} is already in the list above. Tick its box to count it.`);
  if (state.settings.custom.includes(d)) return void (msg.textContent = `${d} is already added.`);
  const ok = await chrome.permissions.request({ origins: [`*://*.${d}/*`] });
  if (!ok) return void (msg.textContent = `Chrome needs your permission before Brief Candle can count ${d}.`);
  await Brief.saveSettings({ custom: [...state.settings.custom, d] });
  await chrome.runtime.sendMessage({ type: 'customSites' });
  input.value = '';
  msg.textContent = `Added ${d}.`;
};

$('prefs').onchange = e => {
  const f = e.target;
  if (f.name && f.checkValidity()) Brief.saveSettings({ [f.name]: read(f) });
  else f.reportValidity();
};
$('prefs').onsubmit = e => e.preventDefault();
$('setupForm').onsubmit = e => {
  e.preventDefault();
  const f = e.target;
  Brief.saveSettings({ limitMin: read(f.limitMin), birth: read(f.birth), expectedAge: read(f.expectedAge), setupDone: true });
};

$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state.days, null, 2)], { type: 'application/json' }));
  el('a', { href: url, download: 'brief-candle-history.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('erase').onclick = () => {
  if (confirm('Erase all your recorded days? Your settings stay. This can’t be undone.')) chrome.runtime.sendMessage({ type: 'erase' });
};

async function draw(changes) {
  state = await Brief.load();
  $('setup').hidden = state.settings.setupDone;
  document.querySelectorAll('.later').forEach(s => { s.hidden = !state.settings.setupDone; });
  document.body.classList.toggle('first', !state.settings.setupDone);
  shelf(); today(); life();
  if (!state.settings.setupDone) {
    $('head').textContent = 'Light your first candle';
    $('firstCandle').replaceChildren(Brief.lamp(1, { w: 110, h: 400 }));
  }
  if (!changes || changes.settings) { fill($('prefs')); siteChecks(); if (!changes) fill($('setupForm')); }
}
const t = new Date();
document.querySelectorAll('input[type=date]').forEach(i => { i.max = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; });
chrome.storage.onChanged.addListener(draw);
addEventListener('resize', life);
draw();
