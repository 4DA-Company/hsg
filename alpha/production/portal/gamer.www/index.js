const config = require('./config');

class Backend {
  request(msg) { }
  on(msg) { }
}

class CustomBackend extends Backend {
  constructor() {
    super();
    this.timer = null;
    this.tick = 0;
    this.role = 'spectator'; // 'spectator' | 'player'
    this.playerSide = 'home';
    this.targetZone = null;
    this.latestNotice = 'MAYA TELEMETRY LINK ESTABLISHED • SELECT ANY CHANNEL CAMERA';
    this.noticeTone = '#7ef9f0';

    this.arenas = {
      arena_footy: {
        sport: 'football', possession: 'home', score: { home: 1, away: 0 }, ball: { col: 1, row: 1 },
        tail: [{ col: 2, row: 1 }, { col: 3, row: 1 }],
        home: [{ col: 0, row: 1 }, { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 1 }],
        away: [{ col: 3, row: 1 }, { col: 2, row: 0 }, { col: 2, row: 1 }, { col: 2, row: 2 }, { col: 1, row: 1 }]
      },
      arena_hoops: {
        sport: 'basketball', possession: 'away', score: { home: 14, away: 16 }, ball: { col: 2, row: 1 },
        tail: [{ col: 1, row: 1 }, { col: 0, row: 1 }],
        home: [{ col: 1, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 0 }, { col: 2, row: 2 }],
        away: [{ col: 2, row: 0 }, { col: 2, row: 1 }, { col: 2, row: 2 }, { col: 3, row: 1 }, { col: 1, row: 1 }]
      },
      arena_puck: {
        sport: 'hockey', possession: 'home', score: { home: 2, away: 2 }, ball: { col: 2, row: 0 },
        tail: [{ col: 3, row: 1 }],
        home: [{ col: 0, row: 1 }, { col: 1, row: 0 }, { col: 1, row: 2 }, { col: 2, row: 0 }, { col: 2, row: 2 }],
        away: [{ col: 3, row: 1 }, { col: 2, row: 0 }, { col: 2, row: 2 }, { col: 1, row: 0 }, { col: 1, row: 2 }]
      }
    };

    this.broadcasters = {
      b_sky_1: { id: 'b_sky_1', callSign: 'SKY-CAM 1', angle: 'TOP_DOWN' },
      b_iso_2: { id: 'b_iso_2', callSign: 'ISO-DRONE 2', angle: 'ISOMETRIC' },
      b_ice_3: { id: 'b_ice_3', callSign: 'RINK-EYE 3', angle: 'TOP_DOWN' }
    };

    this.channels = [
      { cameraId: 'ch_banana::b_sky_1', channelId: 'ch_banana', sillyName: 'Offside Banana TV', broadcasterId: 'b_sky_1', arenaId: 'arena_footy' },
      { cameraId: 'ch_penguin::b_iso_2', channelId: 'ch_penguin', sillyName: 'Slam Dunking Penguins', broadcasterId: 'b_iso_2', arenaId: 'arena_hoops' },
      { cameraId: 'ch_zamboni::b_ice_3', channelId: 'ch_zamboni', sillyName: 'Zamboni Disco Network', broadcasterId: 'b_ice_3', arenaId: 'arena_puck' },
      { cameraId: 'ch_noodles::b_sky_1', channelId: 'ch_noodles', sillyName: 'Puck & Noodles Extra', broadcasterId: 'b_sky_1', arenaId: 'arena_puck' }
    ];

    this.selectedCameraId = this.channels[0].cameraId;
  }

  request(msg) {
    const { action, payload = {} } = msg;

    if (action === 'init' || action === 'enter') {
      if (payload.role) this.role = payload.role;
      this._emitCameraMount();
      this._emitStateTick();
      this._startLoop();
      return;
    }

    if (action === 'select_camera' && payload.cameraId) {
      const found = this.channels.find((c) => c.cameraId === payload.cameraId);
      if (found) {
        this.selectedCameraId = found.cameraId;
        const bcast = this.broadcasters[found.broadcasterId];
        this.latestNotice = `TUNED TO ${found.sillyName.toUpperCase()} • ${bcast.callSign}`;
        this.noticeTone = '#38bdf8';
        this._emitCameraMount();
        this._emitStateTick();
      }
      return;
    }

    if (action === 'suggest_target' && this.role === 'player') {
      this.targetZone = { col: payload.col, row: payload.row };
      this.latestNotice = `TARGET ZONE LOCKED: (${payload.col}, ${payload.row})`;
      this.noticeTone = '#00ff66';
      this._emitStateTick();
      return;
    }

    if (action === 'exit') {
      this._stopLoop();
      this.on({ id: 'exit', data: {} });
    }
  }

  _getActiveChannel() {
    return this.channels.find((c) => c.cameraId === this.selectedCameraId) || this.channels[0];
  }

  _startLoop() {
    if (this.timer) return;
    this.timer = setInterval(() => this._stepAllArenas(), 1600);
  }

  _stopLoop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  _stepAllArenas() {
    this.tick += 1;
    const shift = (list) => list.map((p) => ({
      col: Math.max(0, Math.min(3, p.col + (Math.floor(Math.random() * 3) - 1))),
      row: Math.max(0, Math.min(2, p.row + (Math.floor(Math.random() * 3) - 1)))
    }));

    const watchedArenaId = this._getActiveChannel().arenaId;

    for (const [arenaId, a] of Object.entries(this.arenas)) {
      a.home = shift(a.home);
      a.away = shift(a.away);

      let target;
      if (this.role === 'player' && arenaId === watchedArenaId && a.possession === this.playerSide && this.targetZone) {
        target = { ...this.targetZone };
        this.targetZone = null;
      } else {
        const active = a[a.possession];
        target = active[Math.floor(Math.random() * active.length)];
      }

      a.ball = { ...target };

      const goalCol = a.possession === 'home' ? 3 : 0;
      a.tail = this._buildTail(a.ball, goalCol);

      const opp = a.possession === 'home' ? 'away' : 'home';
      const att = a[a.possession].filter((p) => p.col === target.col && p.row === target.row).length;
      const def = a[opp].filter((p) => p.col === target.col && p.row === target.row).length;

      if (def > att) {
        a.possession = opp;
        if (arenaId === watchedArenaId) {
          this.latestNotice = `TURNOVER AT (${target.col},${target.row}) • ${opp.toUpperCase()} INTERCEPTS`;
          this.noticeTone = '#fb7185';
        }
      } else if (target.col === goalCol && target.row === 1) {
        const pts = a.sport === 'basketball' ? 2 : 1;
        a.score[a.possession] += pts;
        if (arenaId === watchedArenaId) {
          this.latestNotice = `GOAL! ${a.possession.toUpperCase()} SCORES (+${pts}) • ${a.score.home} - ${a.score.away}`;
          this.noticeTone = '#00ff66';
        }
        a.possession = opp;
        a.ball = { col: a.possession === 'home' ? 1 : 2, row: 1 };
      }
    }

    this._emitStateTick();
  }

  _buildTail(start, goalCol) {
    const tail = [];
    let c = start.col;
    let r = start.row;
    while (c !== goalCol || r !== 1) {
      c += Math.sign(goalCol - c);
      r += Math.sign(1 - r);
      tail.push({ col: c, row: r });
    }
    return tail.length ? tail : [{ col: goalCol, row: 1 }];
  }

  _buildBannerSvg() {
    const ch = this._getActiveChannel();
    const arena = this.arenas[ch.arenaId];
    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 44" preserveAspectRatio="none">
        <rect x="1" y="1" width="918" height="42" rx="8" fill="#070b14" stroke="#1e293b" stroke-width="1.5" />
        <polygon points="14,14 24,22 14,30" fill="${this.noticeTone}" />
        <text x="36" y="27" fill="${this.noticeTone}" font-family="'JetBrains Mono', monospace" font-size="13" font-weight="700" letter-spacing="1.2">
          ${this.latestNotice}
        </text>
        <text x="902" y="27" text-anchor="end" fill="#94a3b8" font-family="'JetBrains Mono', monospace" font-size="12" font-weight="600">
          ${arena.sport.toUpperCase()} • TICK ${String(this.tick).padStart(3, '0')}
        </text>
      </svg>
    `;
  }

  _buildStaticCameraSvg(cameraId) {
    const ch = this.channels.find((c) => c.cameraId === cameraId) || this.channels[0];
    const bcast = this.broadcasters[ch.broadcasterId];
    const arena = this.arenas[ch.arenaId];

    const W = 800;
    const H = 520;
    const padX = 60;
    const padY = 54;
    const cellW = (W - padX * 2) / 4;
    const cellH = (H - padY * 2) / 3;

    const theme = {
      football: { bg: '#07140e', cell: 'rgba(16, 185, 129, 0.08)', stroke: '#134e3a', goal: '#f59e0b', ball: '#00ff66' },
      basketball: { bg: '#18100a', cell: 'rgba(217, 119, 6, 0.10)', stroke: '#78350f', goal: '#38bdf8', ball: '#fb923c' },
      hockey: { bg: '#09131c', cell: 'rgba(186, 230, 253, 0.09)', stroke: '#1e3a5f', goal: '#fb7185', ball: '#e2e8f0' }
    }[arena.sport];

    const project = (col, row) => {
      const cx = padX + (col + 0.5) * cellW;
      const cy = padY + (row + 0.5) * cellH;
      if (bcast.angle === 'ISOMETRIC') {
        return {
          x: Math.round((cx - W / 2) * 0.88 + (cy - H / 2) * 0.28 + W / 2),
          y: Math.round((cy - H / 2) * 0.68 + H / 2 + 22)
        };
      }
      return { x: Math.round(cx), y: Math.round(cy) };
    };

    let zonesSvg = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const isGoal = (c === 0 || c === 3) && r === 1;
        const x = padX + c * cellW;
        const y = padY + r * cellH;
        const center = project(c, r);
        zonesSvg += `
          <rect data-zone="${c},${r}" data-cx="${center.x}" data-cy="${center.y}"
            x="${x}" y="${y}" width="${cellW}" height="${cellH}"
            fill="${isGoal ? 'rgba(245,158,11,0.16)' : theme.cell}"
            stroke="${isGoal ? theme.goal : theme.stroke}" stroke-width="2" />
          <text x="${x + 10}" y="${y + 20}" fill="#64748b" font-family="monospace" font-size="11">(${c},${r})</text>
        `;
      }
    }

    const headerTitle = this.role === 'player'
      ? `PLAYER TACTICAL VIEW • ${arena.sport.toUpperCase()}`
      : `${ch.sillyName.toUpperCase()} • ${bcast.callSign} (${arena.sport.toUpperCase()})`;

    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"
           data-camera-id="${ch.cameraId}" data-ball-color="${theme.ball}">
        <rect width="${W}" height="${H}" rx="12" fill="${theme.bg}" />
        ${zonesSvg}
        <g id="layer-tail"></g>
        <g id="layer-target"></g>
        <g id="layer-players"></g>
        <g id="layer-ball"></g>
        <g id="camera-hud">
          <rect x="16" y="12" width="430" height="28" rx="6" fill="#070b14" stroke="#1e293b" />
          <circle cx="30" cy="26" r="5" fill="#00ff66" />
          <text x="44" y="30" fill="#7ef9f0" font-family="monospace" font-size="11" font-weight="bold">${headerTitle}</text>
          <text id="hud-score" x="${W - 20}" y="30" text-anchor="end" fill="#e2e8f0" font-family="monospace" font-size="14" font-weight="bold"></text>
        </g>
      </svg>
    `;
  }

  _emitCameraMount() {
    const active = this._getActiveChannel();
    const cameraList = this.role === 'player'
      ? []
      : this.channels.map((ch) => {
        const bcast = this.broadcasters[ch.broadcasterId];
        const arena = this.arenas[ch.arenaId];
        return {
          cameraId: ch.cameraId,
          channelName: ch.sillyName,
          callSign: bcast.callSign,
          sport: arena.sport,
          active: ch.cameraId === active.cameraId
        };
      });

    this.on({
      id: 'camera_mount',
      data: {
        feeds: [{
          cameraId: active.cameraId,
          arenaId: active.arenaId,
          svg: this._buildStaticCameraSvg(active.cameraId)
        }],
        cameras: cameraList,
        playerMeta: this.role === 'player' ? { side: this.playerSide.toUpperCase(), sport: 'FOOTBALL' } : null,
        bannerSvg: this._buildBannerSvg()
      }
    });
  }

  _emitStateTick() {
    const arenas = {};
    for (const [arenaId, a] of Object.entries(this.arenas)) {
      arenas[arenaId] = this.role === 'player'
        ? { tick: this.tick, score: { ...a.score }, ball: { ...a.ball }, home: a.home, away: a.away, targetZone: this.targetZone }
        : { tick: this.tick, score: { ...a.score }, ball: { ...a.ball }, home: a.home, away: a.away, tail: a.tail };
    }

    this.on({
      id: 'state_tick',
      data: {
        arenas,
        targetLabel: this.targetZone ? `ZONE (${this.targetZone.col}, ${this.targetZone.row})` : 'AUTO-SOLVER',
        bannerSvg: this._buildBannerSvg()
      }
    });
  }
}

class Console extends require('./system') {
  constructor(config) {
    super(config.access, false);
    this.client = config.client;

    this.connect(this.host)
  }

  onGranted(data) {
    console.log('granted', data)
    const { context, ws } = this.client;
    portal.send('access', { granted: true, message: data }, context, ws);

    this.request(this.address, config.peers.broadcaster, 'subscribe', { mode: 'player', arenaAddr: config.peers.football })

    this.request(this.address, config.peers.football, 'subscribe', {
      role: 'player',
      name: 'Gamer Portal',
      meta: {
        side: 'home' // or 'away'
      }
    });

  }

  onDenied(data) {
    console.log('denied', data)
    const { context, ws } = this.client;
    portal.send('access', { granted: false, message: this.credential }, context, ws);
  }

  onEvent(id, packet) {
    const data = JSON.parse(packet.transformer.data)
    const { context, ws } = this.client;
    console.log('event', id)
    portal.send(id, data, context, ws)
  }

  onResponse(id, packet) {
    const data = JSON.parse(packet.transformer.data);
    console.log(id, data);
  }

  handleClientRequest(action, payload) {
    console.log(action, payload)
    switch (action) {
      /**the rest of the protocol between console and arena
       * Everything is broascasted from the arena via camera SPs
       * So the data arrives here only via cameras to then be forwarded to the web UI
       * The user subscribe/unsubscribe to cameras to view the match
       * A user can subscribe to more than one camera.
       */
    }
  }

  handleExit(data) {
    this.signoff(this.credential);
  }
}

const portal = new class extends require('./portal').NonSecure {
  constructor() {
    super(config.port, config.home);
    this.start(() => console.log('on', config.port));
  }

  onConnection(context, ws) {
    this.send('init', {}, context, ws);
    this.handleAccess(config.system.access, context, ws)
  }

  onClose(context, ws) {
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
        host: data.domain,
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