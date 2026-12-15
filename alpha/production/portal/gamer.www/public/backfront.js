document.state = {};

class Backend {
  request(msg) {}
  on(msg) {}
}

class Proxy {
  constructor() {
    this.initialize();
  }

  initialize() {
    this.dashboard = document.getElementById('dashboard');
    this.dashboard.on = (msg) => this.onrequest(msg);
  }

  onmessage(msg) { this.update(JSON.parse(msg.data)); }
  onrequest(msg) { this.send(msg); }

  update(msg) { this.dashboard.update(msg); }
  send(msg) {}
}

class RemoteProxy extends Proxy {
  constructor() {
    super();
  }

  get host() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}`;
  }

  initialize() {
    super.initialize();
    this.socket = new WebSocket(this.host);
    this.socket.onmessage = (msg) => this.onmessage(msg);
  }

  send(msg) {
    // Normalize { action, payload } -> { id, data } expected by portal.onAction(id, data)
    const packet = msg.id
      ? msg
      : { id: msg.action, data: msg.payload || {} };
    this.socket.send(JSON.stringify(packet));
  }
}

class SecureProxy extends RemoteProxy {
  initialize() {
    super.initialize();
    this.lobby = document.getElementById('lobby');
    this.lobby.on = (msg) => this.onrequest(msg);
  }

  update(msg) {
    const { id, data } = msg;
    console.log(id, data)
    if (id === 'access') {
      if (data.granted) {
        document.state.context = data;
        this.lobby.hide();
        this.dashboard.show();
      } else {
        this.lobby.show();
        this.dashboard.hide();
        this.lobby.message = data.message;
      }
      return;
    }

    if (id === 'exit') {
      this.dashboard.hide();
      this.lobby.show();
      return;
    }

    super.update(msg);
  }
}

export { SecureProxy as Proxy };