// Online play over Photon Realtime (Photon Cloud), the same cloud GST uses
// through Photon Fusion. Every client sends its hero state ~12 times a second
// and short "action" events (slash, jump…); everyone renders the others.
//
// Photon is loaded as a classic script (js/vendor/photon-realtime.js -> window.Photon).
import { PHOTON_APP_ID, PHOTON_REGION, APP_VERSION } from './net-config.js?v=240';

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
  }

  get available() { return !!(window.Photon && this.appId); }
  get online() { return this.status === 'online'; }
  get count() { return this.online ? this.client.myRoomActorCount() : 0; }

  _set(status, text) { this.status = status; this.onStatus(status, text || ''); }

  connect(nick, room) {
    if (!this.available) { this._set('offline', this.appId ? 'Photon SDK не загрузился' : 'нет Photon AppId'); return; }
    this.disconnect();
    const P = window.Photon, LBC = P.LoadBalancing.LoadBalancingClient;
    const c = this.client = new LBC(P.ConnectionProtocol.Wss, this.appId, APP_VERSION);
    this.nick = (nick || 'Странник').slice(0, 16);
    this.room = (room || 'общий').slice(0, 24);
    c.setLogLevel && c.setLogLevel(P.LogLevel.ERROR);
    c.myActor().setName(this.nick);
    c.myActor().setCustomProperty('n', this.nick);
    c.onStateChange = (st) => {
      if (st === LBC.State.ConnectedToMaster || st === LBC.State.JoinedLobby) {
        if (!c.isJoinedToRoom() && !this._joining) {
          this._joining = true;
          c.joinRoom(this.room, { createIfNotExists: true }, { maxPlayers: 16, emptyRoomLiveTime: 10000 });
        }
      } else if (st === LBC.State.Joined) {
        this._joining = false;
        this._set('online', this.room);
      } else if (st === LBC.State.Disconnected || st === LBC.State.Error) {
        this._joining = false;
        for (const id of this.players.keys()) this.onLeave(id);
        this.players.clear();
        if (this.status !== 'offline') this._set('offline', 'соединение потеряно');
      } else {
        this._set('connecting', LBC.StateToName ? LBC.StateToName(st) : '');
      }
    };
    c.onError = (code, msg) => { this._set('error', `${msg || 'ошибка'} (${code})`); };
    c.onActorLeave = (actor) => {
      this.players.delete(actor.actorNr);
      this.onLeave(actor.actorNr);
    };
    c.onEvent = (code, data, actorNr) => {
      if (code === EV_STATE) {
        const p = this.players.get(actorNr) || {};
        p.nick = data.n || p.nick || ('#' + actorNr);
        p.state = data.s; p.t = performance.now();
        this.players.set(actorNr, p);
        this.onState(actorNr, p.nick, data.s);
      } else if (code === EV_ACTION) {
        this.onAction(actorNr, data);
      }
    };
    this._set('connecting', 'подключение к Photon…');
    try { c.connectToRegionMaster(this.region); } catch (e) { this._set('error', String(e.message || e)); }
  }

  disconnect() {
    if (this.client) { try { this.client.disconnect(); } catch (e) { /* ignore */ } }
    this.client = null;
    for (const id of this.players.keys()) this.onLeave(id);
    this.players.clear();
    if (this.status !== 'offline') this._set('offline', '');
  }

  // throttled hero state (~12 Hz)
  sendState(dt, arr) {
    if (!this.online) return;
    this._sendT += dt;
    if (this._sendT < 0.083) return;
    this._sendT = 0;
    this.client.raiseEvent(EV_STATE, { n: this.nick, s: arr.map((v) => Math.round(v * 100) / 100) });
  }

  sendAction(arr) {
    if (this.online) this.client.raiseEvent(EV_ACTION, arr);
  }

  myActorNr() { return this.online ? this.client.myActor().actorNr : 0; }
}
