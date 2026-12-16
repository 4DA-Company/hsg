const config = require('./config');

class Console extends require('./system') {
  constructor(cfg) {
    super(cfg.access, false);
    this.client = cfg.client;
    this.side = config.side || (this.address.includes('away') ? 'away' : 'home');

    this.connect(this.host);
  }

  onGranted(data) {
    console.log('[GamerConsole] granted:', data);
    const { context, ws } = this.client;
    portal.send('access', { granted: true, message: data }, context, ws);

    // 1. Request one-time official camera SVG mount from the Broadcaster SP
    if (config.peers?.broadcaster) {
      this.request(this.address, config.peers.broadcaster, 'subscribe', {
        mode: 'player',
        side: this.side,
        arenaAddr: config.peers.football
      });
    }

    // 2. Subscribe to the Arena SP for live in-place state_tick updates (fog-of-war player view)
    if (config.peers?.football) {
      this.request(this.address, config.peers.football, 'subscribe', {
        role: 'player',
        name: `Gamer (${this.side.toUpperCase()})`,
        meta: { side: this.side }
      });
    }
  }

  onDenied(data) {
    console.log('[GamerConsole] denied:', data);
    const { context, ws } = this.client;
    portal.send('access', { granted: false, message: this.credential }, context, ws);
  }

  onEvent(id, packet) {
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};
    const { context, ws } = this.client;

    // Forwards:
    // - 'camera_mount' from Broadcaster SP (mounts static SVG once)
    // - 'state_tick' from Arena SP (updates document.state & SVG in place)
    // - 'target_locked' from Team SP (confirms leader's tactical target)
    portal.send(id, data, context, ws);
  }

  onResponse(id, packet) {
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};
    console.log('[GamerConsole] response:', id, data);
  }

  handleClientRequest(action, payload = {}) {
    switch (action) {
      case 'suggest_target': {
        // Player is Team Leader: send tactical decision directly to owned Team SP
        const teamAddr = config.peers?.team;
        if (teamAddr && payload.col !== undefined && payload.row !== undefined) {
          this.request(this.address, teamAddr, 'suggest_target', {
            col: Number(payload.col),
            row: Number(payload.row)
          });
        }
        break;
      }

      case 'clear_target': {
        const teamAddr = config.peers?.team;
        if (teamAddr) {
          this.request(this.address, teamAddr, 'reset', {});
        }
        break;
      }
    }
  }

  handleExit() {
    if (config.peers?.broadcaster) {
      this.request(this.address, config.peers.broadcaster, 'unsubscribe', {});
    }
    if (config.peers?.football) {
      this.request(this.address, config.peers.football, 'unsubscribe', {});
    }
    this.signoff(this.credential);
  }
}

const portal = new class extends require('./portal').NonSecure {
  constructor() {
    super(config.port, config.home);
    this.start(() => console.log('[GamerPortal] listening on', config.port));
  }

  onConnection(context, ws) {
    this.send('init', {}, context, ws);
    if (config.system?.access) {
      this.handleAccess(config.system.access, context, ws);
    }
  }

  onClose(context) {
    context.console?.handleExit();
  }

  onAction(id, data, context, ws) {
    switch (id) {
      case 'access': this.handleAccess(data, context, ws); break;
      case 'exit': this.handleExit(data, context, ws); break;
      default: this.handleRequest(id, data, context, ws); break;
    }
  }

  handleAccess(data, context, ws) {
    context.config = {
      access: {
        host: data.domain || data.host,
        credential: {
          accesskey: data.accessKey || data.accesskey,
          address: data.address,
          password: data.password,
          context: {}
        }
      }
    };
    context.console = new Console({ ...context.config, client: { context, ws } });
  }

  handleExit(data, context, ws) {
    context.console?.handleExit(data);
    this.send('exit', data, context, ws);
  }

  handleRequest(id, data, context, ws) {
    context.console?.handleClientRequest(id, data);
  }
};