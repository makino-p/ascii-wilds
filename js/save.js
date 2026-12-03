// Saving progress and player data.
//
// 1. Always: localStorage of this browser (instant, offline).
// 2. Inside Telegram (the game opened as a Telegram Mini App from a bot): Telegram CloudStorage –
//    every Telegram user gets free per-bot key/value storage on Telegram's own servers, so the same
//    progress shows up on the phone and on the desktop client. No server of our own is needed.
// 3. Anywhere: a "save code" – the whole profile packed into one text line to copy and paste.
//
// What is saved: story progress, chosen hero, weapons and skins of every hero, nick, room, day/night,
// settings and statistics (victories, crystals, chapters, deaths, play time).

const PREFIX = 'aw3_';
const SKIP = new Set(['aw3_ts']);
const CHUNK = 3800;                 // CloudStorage allows 4096 characters per value
const TG_SDK = 'https://telegram.org/js/telegram-web-app.js';

function localKeys() {
  const out = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(PREFIX) && !SKIP.has(k)) out.push(k); } } catch (e) { /* no storage */ }
  return out;
}
function snapshot() {
  const data = {};
  for (const k of localKeys()) { try { data[k] = localStorage.getItem(k); } catch (e) { /* ignore */ } }
  return { v: 1, ts: Number(lsGet('aw3_ts')) || Date.now(), data };
}
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
function restore(snap) {
  if (!snap || typeof snap.data !== 'object') return false;
  for (const [k, v] of Object.entries(snap.data)) if (k.startsWith(PREFIX) && typeof v === 'string') lsSet(k, v);
  lsSet('aw3_ts', String(snap.ts || Date.now()));
  return true;
}
const toB64 = (s) => btoa(unescape(encodeURIComponent(s)));
const fromB64 = (s) => decodeURIComponent(escape(atob(s)));

function loadScript(src, ms) {
  return new Promise((res) => {
    const sc = document.createElement('script');
    const t = setTimeout(() => res(false), ms);
    sc.src = src; sc.async = true;
    sc.onload = () => { clearTimeout(t); res(true); };
    sc.onerror = () => { clearTimeout(t); res(false); };
    document.head.appendChild(sc);
  });
}
// promise wrappers for the callback-style CloudStorage API
const cs = () => window.Telegram.WebApp.CloudStorage;
const csGet = (keys) => new Promise((res) => { try { cs().getItems(keys, (err, v) => res(err ? null : v)); } catch (e) { res(null); } });
const csSet = (k, v) => new Promise((res) => { try { cs().setItem(k, v, (err, ok) => res(!err && ok)); } catch (e) { res(false); } });

export class Save {
  constructor() {
    this.tg = null;            // Telegram.WebApp when running inside Telegram
    this.status = 'локально (этот браузер)';
    this.timer = 0;
    this.started = performance.now();
    this.onStatus = null;
  }

  // must be awaited before the game reads its saved values
  async init() {
    lsGet('aw3_ts') || lsSet('aw3_ts', String(Date.now()));
    const inTg = /tgWebApp/.test(location.hash + location.search) || !!window.Telegram?.WebApp?.initData;
    if (!inTg) return this;
    if (!window.Telegram?.WebApp) await loadScript(TG_SDK, 4000);
    const W = window.Telegram?.WebApp;
    if (!W || !W.initData) return this;
    this.tg = W;
    try { W.ready(); W.expand(); W.disableVerticalSwipes?.(); } catch (e) { /* old client */ }
    const u = W.initDataUnsafe?.user;
    if (u && !JSON.parse(lsGet('aw3_nick') || 'null')) lsSet('aw3_nick', JSON.stringify((u.username || u.first_name || 'Странник').slice(0, 16)));
    if (!W.CloudStorage || !W.isVersionAtLeast?.('6.9')) { this.status = 'Telegram (облако недоступно в этой версии)'; return this; }
    const cloud = await Promise.race([this._readCloud(), new Promise((r) => setTimeout(() => r(null), 3000))]);
    const localTs = Number(lsGet('aw3_ts')) || 0;
    if (cloud && cloud.ts > localTs) { restore(cloud); this.status = 'облако Telegram · загружено'; }
    else { this.status = 'облако Telegram'; this.push(); }
    return this;
  }

  async _readCloud() {
    const head = await csGet(['aw3_n']);
    const n = head && Number(head.aw3_n);
    if (!n) return null;
    const keys = Array.from({ length: n }, (_, i) => 'aw3_p' + i);
    const parts = await csGet(keys);
    if (!parts) return null;
    try { return JSON.parse(keys.map((k) => parts[k] || '').join('')); } catch (e) { return null; }
  }

  // write everything to the cloud (chunked)
  async push() {
    if (!this.tg) return false;
    const txt = JSON.stringify(snapshot());
    const n = Math.ceil(txt.length / CHUNK);
    let ok = true;
    for (let i = 0; i < n; i++) ok = (await csSet('aw3_p' + i, txt.slice(i * CHUNK, (i + 1) * CHUNK))) && ok;
    ok = (await csSet('aw3_n', String(n))) && ok;
    this.status = ok ? 'облако Telegram · сохранено ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : 'облако Telegram · ошибка записи';
    if (this.onStatus) this.onStatus(this.status);
    return ok;
  }

  // something changed: stamp the time and sync a few seconds later (batches many changes)
  touch() {
    lsSet('aw3_ts', String(Date.now()));
    clearTimeout(this.timer);
    if (this.tg) this.timer = setTimeout(() => this.push(), 4000);
  }

  // statistics
  stats() { try { return JSON.parse(lsGet('aw3_stats')) || {}; } catch (e) { return {}; } }
  stat(key, add = 1) {
    const s = this.stats();
    s[key] = (s[key] || 0) + add;
    lsSet('aw3_stats', JSON.stringify(s));
    this.touch();
  }
  // call every frame: counts play time and notices any saved value that changed (story, settings…)
  tick() {
    const now = performance.now();
    if (now - (this._chk || 0) < 15000) return;
    this._chk = now;
    const m = (now - this.started) / 60000;
    if (m >= 1) { this.started = now; this.stat('minutes', Math.floor(m)); }
    const sig = JSON.stringify(snapshot().data);
    if (this._sig !== undefined && sig !== this._sig) this.touch();
    this._sig = sig;
  }

  exportCode() { return 'AW3:' + toB64(JSON.stringify(snapshot())); }
  importCode(code) {
    try {
      const s = String(code).trim();
      if (!s.startsWith('AW3:')) return false;
      const snap = JSON.parse(fromB64(s.slice(4)));
      snap.ts = Date.now();
      if (!restore(snap)) return false;
      return true;
    } catch (e) { return false; }
  }
}
