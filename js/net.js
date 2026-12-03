// Online play over Photon Realtime (Photon Cloud), the same cloud GST uses
// through Photon Fusion. Every client sends its hero state ~12 times a second
// and short "action" events (slash, jump…); everyone renders the others.
//
// Photon is loaded as a classic script (js/vendor/photon-realtime.js -> window.Photon).
import { PHOTON_APP_ID, PHOTON_REGION, APP_VERSION } from './net-config.js?v=290';

const EV_STATE = 1, EV_ACTION = 2;

export class Net {
  constructor() {
    this.appId = new URLSearchParams(location.search).get('appid') || PHOTON_APP_ID;
    this.region = new URLSearchParams(location.search).get('region') || PHOTON_REGION;
    this.client = null;
    this.status = 'offline';
    this.room = '';
    this.players = new Map();       // actorNr -> { nick, state, t }
    this.onStatus = () => {};
    this.onState = () => {};        // (actorNr, nick, stateArray)
    this.onAction = () => {};       // (actorNr, actionArray)
    this.onLeave = () => {};        // (actorNr)
    this._sendT = 0;
    this.log = [];               // recent connection events (window.AW.net.log)
    this.wanted = false;
    this.retries = 0;
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); });
  }

  get available() { return !!(window.Photon && this.appId); }
  get online() { return this.status === 'online' && !!this.client; }
  get count() { return this.online ? this.client.myRoomActorCount() : 0; }

  _set(status, text) { this.status = status; this.onStatus(status, text || ''); }

  connect(nick, room) {
    if (!this.available) { this._set('offline', this.appId ? 'Photon SDK не загрузился' : 'нет Photon AppId'); return; }
    this.disconnect();
    this.nick = (nick || 'Странник').slice(0, 16);
    this.room = (room || 'общий').slice(0, 24);
    this.wanted = true;          // the player wants to be online: reconnect after any drop
    this.retries = 0;
    this._open();
  }

  // why the last connection ended (shown in the HUD and kept in net.log for debugging)
  _note(text) {
    this.lastReason = text;
    this.log.push(new Date().toLocaleTimeString() + ' ' + text);
    if (this.log.length > 30) this.log.shift();
    console.warn('[net]', text);
  }

  _open() {
    clearTimeout(this._retryT);
    const P = window.Photon, LBC = P.LoadBalancing.LoadBalancingClient;
    if (this.client) { const old = this.client; this.client = null; old.onStateChange = old.onError = old.onEvent = old.onActorLeave = () => {}; try { old.disconnect(); } catch (e) { /* ignore */ } }
    const c = this.client = new LBC(P.ConnectionProtocol.Wss, this.appId, APP_VERSION);
    c.setLogLevel && c.setLogLevel(P.LogLevel.ERROR);
    c.myActor().setName(this.nick);
    c.myActor().setCustomProperty('n', this.nick);
    this._joining = false;
    const mine = () => c === this.client;      // ignore callbacks of a replaced client
    c.onStateChange = (st) => {
      if (!mine()) return;
      if (st === LBC.State.ConnectedToMaster || st === LBC.State.JoinedLobby) {
        if (!c.isJoinedToRoom() && !this._joining) {
          this._joining = true;
          c.joinRoom(this.room, { createIfNotExists: true }, { maxPlayers: 16, emptyRoomLiveTime: 10000 });
        }
      } else if (st === LBC.State.Joined) {
        this._joining = false;
        this.retries = 0;
        this.joinedAt = performance.now();
        this._set('online', this.room);
      } else if (st === LBC.State.Disconnected || st === LBC.State.Error) {
        this._joining = false;
        this._dropAll();
        const was = this.joinedAt ? Math.round((performance.now() - this.joinedAt) / 1000) : 0;
        this._note(`разрыв (${LBC.StateToName ? LBC.StateToName(st) : st}) через ${was} с: ${this.lastError || 'без ошибки'}`);
        this.joinedAt = 0;
        this._scheduleRetry();
      } else {
        this._set('connecting', this.retries ? `переподключение… (${this.retries})` : (LBC.StateToName ? LBC.StateToName(st) : ''));
      }
    };
    c.onError = (code, msg) => {
      if (!mine()) return;
      this.lastError = `${msg || 'ошибка'} (${code})`;
      this._note('ошибка Photon ' + this.lastError);
      // a failed join (room full / closed…) leaves us on the master server: retry later
      if (c.isConnectedToMaster && c.isConnectedToMaster() && !c.isJoinedToRoom()) { this._joining = false; this._scheduleRetry(); }
    };
    c.onActorLeave = (actor) => {
      if (!mine()) return;
      this.players.delete(actor.actorNr);
      this._safe(() => this.onLeave(actor.actorNr));
    };
    c.onEvent = (code, data, actorNr) => {
      if (!mine() || !data) return;
      // an exception in game code must not reach the Photon client (it would break its message loop)
      this._safe(() => {
        if (code === EV_STATE) {
          if (!Array.isArray(data.s)) return;
          const p = this.players.get(actorNr) || {};
          p.nick = data.n || p.nick || ('#' + actorNr);
          p.state = data.s; p.t = performance.now();
          this.players.set(actorNr, p);
          this.onState(actorNr, p.nick, data.s);
        } else if (code === EV_ACTION) {
          if (Array.isArray(data)) this.onAction(actorNr, data);
        }
      });
    };
    this._set('connecting', this.retries ? `переподключение… (${this.retries})` : 'подключение к Photon…');
    try { c.connectToRegionMaster(this.region); } catch (e) { this._note('connect: ' + (e.message || e)); this._scheduleRetry(); }
  }

  _safe(fn) { try { fn(); } catch (e) { console.error('[net] handler error', e); } }

  _dropAll() {
    for (const id of this.players.keys()) this._safe(() => this.onLeave(id));
    this.players.clear();
  }

  _scheduleRetry() {
    if (!this.wanted) { this._set('offline', ''); return; }
    clearTimeout(this._retryT);
    this.retries++;
    const delay = Math.min(15000, 800 * 2 ** Math.min(this.retries - 1, 5));
    this._set('connecting', `связь потеряна, переподключение через ${Math.round(delay / 1000)} с…`);
    this._retryT = setTimeout(() => { if (this.wanted) this._open(); }, delay);
  }

  // the tab came back to the foreground: if the connection died meanwhile, reconnect at once
  wake() {
    if (this.wanted && this.status !== 'online' && this.client && !this._joining) { this.retries = 0; this._open(); }
  }

  disconnect() {
    this.wanted = false;
    clearTimeout(this._retryT);
    if (this.client) {
      const c = this.client;
      this.client = null;
      c.onStateChange = c.onError = c.onEvent = c.onActorLeave = () => {};
      try { c.disconnect(); } catch (e) { /* ignore */ }
    }
    this._dropAll();
    if (this.status !== 'offline') this._set('offline', '');
  }

  // throttled hero state (~12 Hz)
  sendState(dt, arr) {
    if (!this.online) return;
    this._sendT += dt;
    if (this._sendT < 0.083) return;
    this._sendT = 0;
    // never send NaN / Infinity (they would break other players' logic)
    const s = arr.map((v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0));
    try { this.client.raiseEvent(EV_STATE, { n: this.nick, s }); } catch (e) { this._note('send: ' + (e.message || e)); }
  }

  sendAction(arr) {
    if (!this.online) return;
    try { this.client.raiseEvent(EV_ACTION, arr); } catch (e) { this._note('send: ' + (e.message || e)); }
  }

  myActorNr() { return this.online ? this.client.myActor().actorNr : 0; }
}
