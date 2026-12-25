importScripts('lib.js');

const FILES = ['lib.js', 'font-data.js', 'content.js'];
const scriptId = domain => 'custom-' + domain;

// Every write to days/sessions goes through this queue, so two tabs can't overwrite each other.
let queue = Promise.resolve();
const enqueue = job => (queue = queue.then(job, job));

// Seconds already counted recently. Two windows playing side by side still cost you one second each second.
async function newSeconds(list) {
  const { recent = [] } = await chrome.storage.session.get('recent');
  const seen = new Set(recent);
  const fresh = [...new Set(list)].filter(s => !seen.has(s));
  await chrome.storage.session.set({ recent: [...recent, ...fresh].sort((a, b) => a - b).slice(-120) });
  return fresh.length;
}

const handlers = {
  async flush({ site, seconds, px, id }) {
    const { days, sessions } = await Brief.load();
    const now = Date.now();
    const key = Brief.dayKey(now);
    const day = (days[key] ||= Brief.emptyDay());
    const n = await newSeconds(seconds);
    day.sites[site] = (day.sites[site] || 0) + n;
    day.px += px;
    if (sessions[site] && seconds.length) {
      sessions[site].used += n;
      sessions[site].last = now;
    }
    await chrome.storage.local.set({ days, sessions, lastFlush: id });
  },

  async start({ site, minutes, visit, relight }) {
    const { days, sessions } = await Brief.load();
    const now = Date.now();
    const day = (days[Brief.dayKey(now)] ||= Brief.emptyDay());
    if (visit) day.opens++;
    if (relight) {
      const { settings } = await Brief.load();
      // From where you are now, so relighting always gives the full time.
      day.extra = Math.max(0, Brief.total(day) - settings.limitMin * 60) + minutes * 60;
    }
    sessions[site] = { planned: minutes * 60, used: 0, last: now };
    await chrome.storage.local.set({ days, sessions });
  },

  async leave({ site, visit }, sender) {
    const { days, sessions } = await Brief.load();
    const day = (days[Brief.dayKey(Date.now())] ||= Brief.emptyDay());
    if (visit) day.opens++;
    day.leaves++;
    delete sessions[site];
    await chrome.storage.local.set({ days, sessions });
    // Closing a window's only tab would close the window, so swap that one for a new tab.
    const tabs = await chrome.tabs.query({ windowId: sender.tab.windowId });
    if (tabs.length > 1) await chrome.tabs.remove(sender.tab.id);
    else await chrome.tabs.update(sender.tab.id, { url: 'chrome://newtab/' });
  },

  async dashboard() { await chrome.runtime.openOptionsPage(); },
  async customSites() { await syncCustomSites(); },
  async erase() {
    await chrome.storage.local.remove(['days', 'sessions', 'lastFlush']);
  }
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!Object.hasOwn(handlers, msg.type)) return;
  enqueue(() => handlers[msg.type](msg, sender)).then(() => reply({ ok: true }), e => reply({ ok: false, error: String(e) }));
  return true;
});

async function badge() {
  const { days, settings } = await Brief.load();
  const day = days[Brief.dayKey(Date.now())];
  const sec = Brief.total(day);
  const m = Math.floor(sec / 60);
  await chrome.action.setBadgeText({ text: m ? (m < 100 ? `${m}m` : `${Math.floor(m / 60)}h`) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: sec >= settings.limitMin * 60 ? '#e2675c' : '#c49a7a' });
  await chrome.action.setBadgeTextColor({ color: '#000000' });
}

// Domains the user added get the clock only while Chrome still holds their permission for that domain.
async function syncCustomSites() {
  const { settings } = await Brief.load();
  const have = (await chrome.scripting.getRegisteredContentScripts()).map(s => s.id);
  const want = [];
  for (const d of settings.custom) {
    if (await chrome.permissions.contains({ origins: [`*://*.${d}/*`] })) want.push(d);
  }
  const gone = have.filter(id => !want.some(d => scriptId(d) === id));
  if (gone.length) await chrome.scripting.unregisterContentScripts({ ids: gone });
  const add = want.filter(d => !have.includes(scriptId(d)));
  if (add.length) {
    await chrome.scripting.registerContentScripts(add.map(d => ({
      id: scriptId(d), matches: [`*://*.${d}/*`], js: FILES, runAt: 'document_start'
    })));
    await injectOpenTabs(add.map(d => `*://*.${d}/*`));
  }
}

// Tabs that were open before the clock was installed would otherwise need a refresh.
async function injectOpenTabs(url, excluded = []) {
  for (const tab of await chrome.tabs.query({ url })) {
    if (tab.discarded || excluded.some(h => tab.url && new URL(tab.url).hostname === h)) continue;
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const cs = chrome.runtime.getManifest().content_scripts[0];
  await syncCustomSites();
  await injectOpenTabs(cs.matches, cs.exclude_matches.map(m => m.split('/')[2]));
  await badge();
  if (reason === 'install') await chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(badge);
// Settings changes and the 4 am turnover should reach the toolbar badge too.
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.settings || ch.days)) badge(); });
chrome.alarms.create('badge', { periodInMinutes: 15 });
chrome.alarms.onAlarm.addListener(badge);
chrome.permissions.onRemoved.addListener(() => enqueue(syncCustomSites));
