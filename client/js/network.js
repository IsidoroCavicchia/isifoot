import { WS_URL } from './config.js';

// Client WebSocket minimal avec abonnements par type de message.
export class Network {
  constructor() {
    this.ws = null;
    this.handlers = new Map();
    this.rtt = null;
    this.pingTimer = null;
  }

  on(type, fn) {
    this.handlers.set(type, fn);
  }

  get connected() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(WS_URL || `${proto}://${location.host}/ws`);
    this.ws = ws;

    ws.addEventListener('open', () => {
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.send({ t: 'ping', c: Date.now() }), 2000);
    });

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.t === 'pong') {
        this.rtt = Date.now() - msg.c;
        this.handlers.get('ping')?.(this.rtt);
        return;
      }
      this.handlers.get(msg.t)?.(msg);
    });

    ws.addEventListener('close', () => {
      clearInterval(this.pingTimer);
      this.rtt = null;
      this.handlers.get('close')?.();
    });
  }

  send(msg) {
    if (this.connected) this.ws.send(JSON.stringify(msg));
  }
}
