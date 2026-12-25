const $ = id => document.getElementById(id);
document.head.append(Object.assign(document.createElement('style'), { textContent: Brief.CANDLE_CSS }));
let state;

function siteList(ul, day) {
  const rows = Object.entries(day.sites).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
  const max = rows[0]?.[1];
  ul.replaceChildren(...rows.slice(0, 3).map(([k, s]) => {
    const bar = Brief.el('i');
    bar.style.width = `${(s / max) * 100}%`;
    return Brief.el('li', {}, Brief.el('span', {}, Brief.siteName(k)), Brief.el('span', {}, Brief.mins(s)), bar);
  }));
  return rows.length;
}

function countdown() {
  const { settings } = state, now = Date.now();
  const death = settings.showLife && Brief.deathDate(settings);
  $('life').hidden = !(death > now);
  if (death > now) $('life').textContent = `${Brief.countdown(death - now)} of life left`;
}

async function draw() {
  state = await Brief.load();
  const { settings, days } = state, now = Date.now();
  const day = days[Brief.dayKey(now)] || Brief.emptyDay();
  const used = Brief.total(day), limit = settings.limitMin * 60;
  $('candle').replaceChildren(Brief.candle(1 - used / limit, { ghost: true, w: 60, h: 130, lit: used < limit + day.extra }));
  $('used').textContent = used ? Brief.mins(used) : '0 min';
  $('of').textContent = used > limit ? `${Brief.mins(used - limit)} past your ${settings.limitMin}` : `of ${settings.limitMin} min today`;
  $('empty').hidden = siteList($('sites'), day) > 0;
  const off = settings.snoozeUntil > now;
  $('snooze').textContent = off
    ? `Turn back on (off until ${new Date(settings.snoozeUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})`
    : 'Turn off for 1 hour';
  $('snooze').onclick = () => Brief.saveSettings({ snoozeUntil: off ? 0 : now + 3600000 });
  countdown();
}
$('week').onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
chrome.storage.onChanged.addListener(draw);
draw().then(() => setInterval(countdown, 1000));
