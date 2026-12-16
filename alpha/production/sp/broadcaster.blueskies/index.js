const config = require('./config');
const { Studio } = require('./studio');

const system = new class extends require('./system') {
  constructor() {
    super(config.system);
    this.studio = new Studio(config.station);
    // Downstream portal subscribers: viewerAddr -> { address, arenaAddr, mode, side, mounted }
    this.viewers = new Map();
  }

  onDenied(data) {
    console.error('[BroadcasterSP] denied:', data);
  }

  onGranted(data) {
    console.log('[BroadcasterSP] granted:', data);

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

    if (id === 'subscribe' && data.subscribed) {
      console.log(`[BroadcasterSP] Subscribed to arena: ${from} (${data.arenaId})`);
      this.studio.registerArena(from, {
        arenaId: data.arenaId,
        sport: data.state?.sport || 'football',
        svg: data.svg,
        state: data.state
      });

      // Notify any waiting player viewers with their one-time camera_mount SVG
      for (const viewer of this.viewers.values()) {
        if (viewer.mode === 'player' && viewer.arenaAddr === from && !viewer.mounted) {
          this._notifyPlayerCameraMount(viewer);
        }
      }

      // Push initial SVG frame to spectator viewers
      this._pushSvgToViewersOf(from);
    }
  }

  onEvent(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};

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
        this.response(packet, id, {
          station: config.station,
          channels: this.studio.listChannels()
        });
        break;

      case 'official_camera':
      case 'subscribe': {
        const defaultArena = Object.values(this.peers || {})[0];
        const arenaAddr = data.arenaAddr || defaultArena;
        const mode = (id === 'official_camera' || data.mode === 'player') ? 'player' : 'spectator';

        const viewer = {
          address: from,
          arenaAddr,
          mode,
          side: data.side || 'home',
          mounted: false
        };
        this.viewers.set(from, viewer);

        this.response(packet, id, { subscribed: true, mode, arenaAddr });

        // Push camera_mount or initial svg_frame via notify so the portal's onEvent handles it
        if (mode === 'player') {
          this._notifyPlayerCameraMount(viewer);
        } else if (mode === 'spectator'){
          this._notifySpectatorCameraMount(viewer)}
          else{
          this._pushSvgToViewersOf(arenaAddr);
        }
        break;
      }

      case 'switch_arena': {
        const viewer = this.viewers.get(from);
        if (!viewer || viewer.mode === 'player') {
          this.response(packet, id, { switched: false, reason: 'Camera locked for player mode' });
          break;
        }

        if (data.arenaAddr && this.studio.feeds.has(data.arenaAddr)) {
          viewer.arenaAddr = data.arenaAddr;
          this.response(packet, id, { switched: true, arenaAddr: viewer.arenaAddr });
          this._pushSvgToViewersOf(viewer.arenaAddr);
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

  _notifyPlayerCameraMount(viewer) {
    const feed = this.studio.feeds.get(viewer.arenaAddr);
    const arenaId = feed?.arenaId || viewer.arenaAddr;
    const sport = feed?.sport || 'football';
    const cameraId = `${viewer.arenaAddr}::${config.station.callSign}`;

    const svg = feed?.svgBase
      || this._renderStaticFieldOnly(viewer.arenaAddr, arenaId, sport);

    viewer.mounted = Boolean(feed?.svgBase);

    this.notify(this.address, viewer.address, 'camera_mount', {
      feed: {
        arenaAddr: viewer.arenaAddr,
        arenaId,
        cameraId,
        channelName: config.station.networkName,
        callSign: config.station.callSign,
        sport,
        svg
      },
      playerMeta: {
        side: viewer.side.toUpperCase(),
        sport: sport.toUpperCase()
      },
      state: feed?.latestState || null
    });
  }

_notifySpectatorCameraMount(viewer) {
    const feed = this.studio.feeds.get(viewer.arenaAddr);
    const arenaId = feed?.arenaId || viewer.arenaAddr;
    const sport = feed?.sport || 'football';
    const cameraId = `${viewer.arenaAddr}::${config.station.callSign}`;

    const svg = this.studio.renderFrameSvg(viewer.arenaAddr, { includeTail: true });
    const channels = this.studio.listChannels().map((ch) => ({
      ...ch,
      broadcasterAddr: this.address,
      active: ch.arenaAddr === viewer.arenaAddr
    }));

    this.notify(this.address, viewer.address, 'camera_mount', {
      feed: {
        arenaAddr: viewer.arenaAddr,
        arenaId,
        cameraId,
        channelName: config.station.networkName,
        callSign: config.station.callSign,
        sport,
        svg
      },
      cameras: channels,
      state: feed?.latestState || null
    });
  }  

  _pushSvgToViewersOf(arenaAddr) {
    for (const viewer of this.viewers.values()) {
      if (viewer.mode === 'player') continue;
      if (viewer.arenaAddr !== arenaAddr) continue;

      const svg = this.studio.renderFrameSvg(arenaAddr, { includeTail: true });

      this.notify(this.address, viewer.address, 'svg_frame', {
        arenaAddr,
        cameraId: `${arenaAddr}::${config.station.callSign}`,
        callSign: config.station.callSign,
        networkName: config.station.networkName,
        svg
      });
    }
  }

  _renderStaticFieldOnly(arenaAddr, arenaId, sport) {
    const prev = this.studio.feeds.get(arenaAddr);
    this.studio.feeds.set(arenaAddr, { arenaAddr, arenaId, sport, svgBase: '', latestState: null });
    const svg = this.studio.renderFrameSvg(arenaAddr, { includeTail: false });
    if (prev) this.studio.feeds.set(arenaAddr, prev);
    else this.studio.feeds.delete(arenaAddr);
    return svg;
  }
};