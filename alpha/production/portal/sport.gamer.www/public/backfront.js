document.state =  {
  
}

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

  get host() { return ''; }

  initialize() {
    super.initialize();
    this.socket = new WebSocket(this.host);
    this.socket.onmessage = (msg) => this.onmessage(msg);
  }

  send(msg) { this.socket.send(JSON.stringify(msg)); }
}

class SecureProxy extends RemoteProxy {
  initialize() {
    super.initialize();
    this.lobby = document.getElementById('lobby');
    this.lobby.on = (msg) => this.onrequest(msg);

    this.welcomeback = document.getElementById('welcomeback');    
  }

  update(msg) {
    const { id, data } = msg;
    console.log(id, data)
    if (id == 'exit'){
      this.dashboard.hide();
      (this.welcomeback || this.lobby).show();
      return
    }

    if (id === 'access') {
      if (data.granted) {
        document.state = { context: data };
        this.lobby.hide();
        this.dashboard.show();
      } else {
        this.lobby.show();
        this.dashboard.hide();
        this.lobby.message = data.message;
      }
    }

    super.update(msg);
  }
}

class CustomBackend extends Backend{

}

class LocalProxy extends Proxy {
  initialize() {
    super.initialize();
    this.backend = new CustomBackend();
    this.backend.on = (msg) => {
      if (msg.id === 'exit') {
        this.dashboard.hide();
        this.presentLobby();
      } else {
        this.update(msg);
      }
    };

    this.presentLobby();
  }

  send(msg) { this.backend.request(msg); }

  presentLobby() {
    const lobby = document.getElementById('lobby');
    lobby.show();
    lobby.on = (msg) => {
      lobby.hide();
      this.dashboard.show();
      this.backend.request({ action: 'enter', payload: msg?.data || {} });
    };
  }
}

//Mockup
//export { LocalProxy as Proxy };

//Real deal
export { SecureProxy as Proxy }