const config = require('./config');
const { Studio } = require('./studio');

const system = new class extends require('./system') {
  constructor() {
    super(config.system);
    this.studio = new Studio(config.station);
    // Downstream portal subscribers: viewerAddr -> { address, arenaAddr, mode }
    this.viewers = new Map();
  }

  onDenied(data) {
    console.error('[BroadcasterSP] denied:', data);
  }

  onGranted(data) {
    console.log('[BroadcasterSP] granted:', data);

    // Subscribe to EVERY Arena SP listed in config.system.peers
    const arenaPeers = Object.values(this.peers || {});
    for (const arenaAddr of arenaPeers) {
      this.studio.registerArena(arenaAddr, {});
      this.request(this.address, arenaAddr, 'subscribe', {
        role: 'broadcaster',
        name: `${config.station.networkName} (${config.station.callSign})`,
        meta: { angle: config.station.angle }
      });
    }
  }

  onResponse(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};

    // Response from an Arena SP to our upstream `subscribe` request
    if (id === 'subscribe' && data.subscribed) {
      console.log(`[BroadcasterSP] Subscribed to arena: ${from} (${data.arenaId})`);
      this.studio.registerArena(from, {
        arenaId: data.arenaId,
        sport: data.state?.sport || 'football',
        svg: data.svg,
        state: data.state
      });

      // Immediately push initial SVG frame to any viewer watching this arena
      this._pushSvgToViewersOf(from);
    }
  }

  onEvent(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};

    // Live game tick arriving from one of our subscribed Arena SPs
    if (id === 'state_tick') {
      this.studio.updateArenaState(from, data);
      this._pushSvgToViewersOf(from);
      return;
    }

    if (id === 'goal' || id === 'turnover' || id === 'match_reset') {
      if (data.state) {
        this.studio.updateArenaState(from, data.state);
      }
      this._pushSvgToViewersOf(from);
    }
  }

  onRequest(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};

    switch (id) {
      case 'check':
        this.response(packet, id, {
          status: 'ok',
          station: config.station,
          arenas: this.studio.listChannels(),
          viewers: this.viewers.size,
          time: Date.now()
        });
        break;

      case 'list':
        // Portals ask which arena channels this Broadcaster covers
        this.response(packet, id, {
          station: config.station,
          channels: this.studio.listChannels()
        });
        break;

      case 'subscribe': {
        // Portal subscribes to receive live SVG frames for a chosen arena
        const defaultArena = Object.values(this.peers || {})[0];
        const arenaAddr = data.arenaAddr || defaultArena;
        const mode = data.mode === 'player' ? 'player' : 'spectator';

        this.viewers.set(from, { address: from, arenaAddr, mode });

        const svg = this.studio.renderFrameSvg(arenaAddr, {
          includeTail: mode === 'spectator'
        });

        this.response(packet, id, {
          subscribed: true,
          arenaAddr,
          cameraId: `${arenaAddr}::${config.station.callSign}`,
          channels: this.studio.listChannels(),
          svg
        });
        break;
      }

      case 'switch_arena': {
        // Spectator tunes this broadcaster feed to another arena peer
        const viewer = this.viewers.get(from);
        if (viewer && data.arenaAddr && this.studio.feeds.has(data.arenaAddr)) {
          viewer.arenaAddr = data.arenaAddr;
          const svg = this.studio.renderFrameSvg(viewer.arenaAddr, {
            includeTail: viewer.mode === 'spectator'
          });
          this.response(packet, id, {
            switched: true,
            arenaAddr: viewer.arenaAddr,
            cameraId: `${viewer.arenaAddr}::${config.station.callSign}`,
            svg
          });
        } else {
          this.response(packet, id, { switched: false, reason: 'Unknown arena' });
        }
        break;
      }

      case 'unsubscribe':
        this.viewers.delete(from);
        this.response(packet, id, { unsubscribed: true });
        break;
    }
  }

  _pushSvgToViewersOf(arenaAddr) {
    for (const viewer of this.viewers.values()) {
      if (viewer.arenaAddr !== arenaAddr) continue;

      const svg = this.studio.renderFrameSvg(arenaAddr, {
        includeTail: viewer.mode === 'spectator'
      });

      this.notify(this.address, viewer.address, 'svg_frame', {
        arenaAddr,
        cameraId: `${arenaAddr}::${config.station.callSign}`,
        callSign: config.station.callSign,
        networkName: config.station.networkName,
        svg
      });
    }
  }
};