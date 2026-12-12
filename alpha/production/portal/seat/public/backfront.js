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
  }

  update(msg) {
    const { id, data } = msg;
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

class _CustomBackend extends Backend {
  constructor() {
    super();
    this.timer = null;
    this.tick = 0;
    this.sport = 'football';
    this.possession = 'home';
    this.score = { home: 1, away: 0 };
    this.ball = { col: 1, row: 1 };
    this.sequenceTail = [{ col: 2, row: 1 }, { col: 3, row: 1 }];
    this.formations = {
      home: [{ col: 0, row: 1 }, { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 1 }],
      away: [{ col: 3, row: 1 }, { col: 2, row: 0 }, { col: 2, row: 1 }, { col: 2, row: 2 }, { col: 1, row: 1 }]
    };

    // Catalog of available Camera SPs on the MAYA network
    this.availableCameras = [
      { cameraId: 'cam_tactical_main', label: 'CAM 01 • MAIN TACTICAL', angle: 'TOP_DOWN' },
      { cameraId: 'cam_skybox_iso', label: 'CAM 02 • SKYBOX ISOMETRIC', angle: 'ISOMETRIC' },
      { cameraId: 'cam_goal_west', label: 'CAM 03 • HOME GOAL LINE', angle: 'GOAL_HOME' },
      { cameraId: 'cam_goal_east', label: 'CAM 04 • AWAY GOAL LINE', angle: 'GOAL_AWAY' }
    ];

    // Active cameras subscribed by the spectator (starts with 1 main camera)
    this.activeCameraIds = ['cam_tactical_main'];
  }

  request(msg) {
    const { action, payload = {} } = msg;

    if (action === 'init' || action === 'enter') {
      this._startLoop();
      this._emitState();
      return;
    }

    if (action === 'add_camera') {
      const nextCam = payload.cameraId
        ? this.availableCameras.find((c) => c.cameraId === payload.cameraId)
        : this.availableCameras.find((c) => !this.activeCameraIds.includes(c.cameraId));

      if (nextCam && !this.activeCameraIds.includes(nextCam.cameraId)) {
        this.activeCameraIds.push(nextCam.cameraId);
        this._emitState();
      }
      return;
    }

    if (action === 'remove_camera') {
      if (this.activeCameraIds.length > 1) {
        this.activeCameraIds = this.activeCameraIds.filter((id) => id !== payload.cameraId);
        this._emitState();
      }
      return;
    }

    if (action === 'exit') {
      this._stopLoop();
      this.on({ id: 'exit', data: {} });
    }
  }

  _startLoop() {
    if (this.timer) return;
    this.timer = setInterval(() => this._stepSimulation(), 1600);
  }

  _stopLoop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  _stepSimulation() {
    this.tick += 1;

    const shift = (list) => list.map((p) => ({
      col: Math.max(0, Math.min(3, p.col + (Math.floor(Math.random() * 3) - 1))),
      row: Math.max(0, Math.min(2, p.row + (Math.floor(Math.random() * 3) - 1)))
    }));

    this.formations.home = shift(this.formations.home);
    this.formations.away = shift(this.formations.away);

    const active = this.formations[this.possession];
    const target = active[Math.floor(Math.random() * active.length)];
    this.ball = { ...target };

    const goalCol = this.possession === 'home' ? 3 : 0;
    this.sequenceTail = this._buildTail(this.ball, goalCol);

    const oppSide = this.possession === 'home' ? 'away' : 'home';
    const attCount = this.formations[this.possession].filter((p) => p.col === target.col && p.row === target.row).length;
    const defCount = this.formations[oppSide].filter((p) => p.col === target.col && p.row === target.row).length;

    if (defCount > attCount) {
      this.possession = oppSide;
    } else if (target.col === goalCol && target.row === 1) {
      this.score[this.possession] += 1;
      this.possession = oppSide;
      this.ball = { col: this.possession === 'home' ? 1 : 2, row: 1 };
    }

    this._emitState();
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

  /**
   * Simulates each Camera SP rendering its own complete, self-contained SVG scene
   * using the standardized tags expected by <hsg-canvas>.
   */
  _renderCameraSvg(cam) {
    const W = 800;
    const H = 520;
    const padX = 60;
    const padY = 50;
    const cellW = (W - padX * 2) / 4;
    const cellH = (H - padY * 2) / 3;

    // Perspective transform per camera angle
    const project = (col, row) => {
      if (cam.angle === 'ISOMETRIC') {
        const cx = padX + (col + 0.5) * cellW;
        const cy = padY + (row + 0.5) * cellH;
        const isoX = (cx - W / 2) * 0.88 + (cy - H / 2) * 0.28 + W / 2;
        const isoY = (cy - H / 2) * 0.68 + H / 2 + 20;
        return { x: isoX, y: isoY };
      }
      if (cam.angle === 'GOAL_AWAY') {
        // Mirrored & zoomed perspective from Away goal
        const invCol = 3 - col;
        return {
          x: padX + (invCol + 0.5) * cellW,
          y: padY + (2 - row + 0.5) * cellH
        };
      }
      return {
        x: padX + (col + 0.5) * cellW,
        y: padY + (row + 0.5) * cellH
      };
    };

    // 1. Pitch & 4x3 Manifold Zones (standard data-zone="c,r")
    let zonesSvg = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const isGoal = (c === 0 || c === 3) && r === 1;
        const x = padX + c * cellW;
        const y = padY + r * cellH;
        zonesSvg += `
          <rect data-zone="${c},${r}" x="${x}" y="${y}" width="${cellW}" height="${cellH}"
            fill="${isGoal ? 'rgba(245,158,11,0.12)' : 'rgba(15,23,42,0.75)'}"
            stroke="${isGoal ? '#f59e0b' : '#1e293b'}" stroke-width="2" />
          <text x="${x + 10}" y="${y + 20}" fill="#64748b" font-family="monospace" font-size="12">(${c},${r})</text>
        `;
      }
    }

    // 2. Sequence Tail Vector (standard id="sequence-tail")
    const ballPt = project(this.ball.col, this.ball.row);
    const tailPts = [ballPt, ...this.sequenceTail.map((z) => project(z.col, z.row))]
      .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(' ');

    const tailSvg = `
      <polyline id="sequence-tail" points="${tailPts}" fill="none" stroke="#7ef9f0"
        stroke-width="4" stroke-dasharray="8 6" stroke-linecap="round" opacity="0.85" />
    `;

    // 3. Player Tokens (standard data-side="home|away")
    const renderPlayers = (list, side, color) =>
      list.map((p, idx) => {
        const pt = project(p.col, p.row);
        const offset = (idx % 2 === 0 ? -12 : 12);
        return `
          <g data-side="${side}" data-zone="${p.col},${p.row}" transform="translate(${(pt.x + offset).toFixed(1)}, ${(pt.y - 8).toFixed(1)})">
            <circle r="13" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="2.5" />
            <text y="4" text-anchor="middle" fill="${color}" font-family="monospace" font-size="11" font-weight="bold">
              ${side === 'home' ? 'H' : 'A'}
            </text>
          </g>
        `;
      }).join('');

    // 4. Ball / Puck Marker (standard id="ball")
    const ballSvg = `
      <g id="ball" data-zone="${this.ball.col},${this.ball.row}" transform="translate(${ballPt.x.toFixed(1)}, ${(ballPt.y + 12).toFixed(1)})">
        <circle r="9" fill="#00ff66" stroke="#080c14" stroke-width="2" />
      </g>
    `;

    // 5. Camera Broadcast Overlay (HUD embedded inside the Camera's SVG)
    const overlaySvg = `
      <g id="camera-hud">
        <rect x="16" y="12" width="260" height="26" rx="6" fill="#070b14" stroke="#1e293b" />
        <circle cx="30" cy="25" r="5" fill="#00ff66" />
        <text x="44" y="29" fill="#7ef9f0" font-family="monospace" font-size="12" font-weight="bold">${cam.label}</text>
        <text x="${W - 20}" y="29" text-anchor="end" fill="#e2e8f0" font-family="monospace" font-size="14" font-weight="bold">
          HOME ${this.score.home} : ${this.score.away} AWAY • T${this.tick}
        </text>
      </g>
    `;

    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" data-camera-id="${cam.cameraId}" part="camera-svg">
        <rect width="${W}" height="${H}" rx="12" fill="#080c14" />
        ${zonesSvg}
        ${tailSvg}
        ${renderPlayers(this.formations.home, 'home', '#38bdf8')}
        ${renderPlayers(this.formations.away, 'away', '#f59e0b')}
        ${ballSvg}
        ${overlaySvg}
      </svg>
    `;
  }

  _emitState() {
    const feeds = this.activeCameraIds
      .map((id) => this.availableCamera(id))
      .filter(Boolean)
      .map((cam) => ({
        cameraId: cam.cameraId,
        label: cam.label,
        svg: this._renderCameraSvg(cam)
      }));

    const canAddMore = this.activeCameraIds.length < this.availableCameras.length;

    this.on({
      id: 'camera_sync',
      data: {
        feeds,
        canAddMore,
        totalAvailable: this.availableCameras.length
      }
    });
  }

  availableCamera(id) {
    return this.availableCameras.find((c) => c.cameraId === id);
  }
}

// Replace CustomBackend inside public/backfront.js with this:

class CustomBackend extends Backend {
  constructor() {
    super();
    this.timer = null;
    this.tick = 0;

    // Three concurrent 4x3 Arenas running different sports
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

    // Shared Broadcasters (can work for multiple Channels)
    this.broadcasters = {
      b_sky_1: { id: 'b_sky_1', callSign: 'SKY-CAM 1', angle: 'TOP_DOWN' },
      b_iso_2: { id: 'b_iso_2', callSign: 'ISO-DRONE 2', angle: 'ISOMETRIC' },
      b_ice_3: { id: 'b_ice_3', callSign: 'RINK-EYE 3', angle: 'TOP_DOWN' }
    };

    // Silly-named Channels sharing broadcasters across sports
    this.channels = [
      { channelId: 'ch_banana', sillyName: 'Offside Banana TV', broadcasterId: 'b_sky_1', arenaId: 'arena_footy' },
      { channelId: 'ch_penguin', sillyName: 'Slam Dunking Penguins', broadcasterId: 'b_iso_2', arenaId: 'arena_hoops' },
      { channelId: 'ch_zamboni', sillyName: 'Zamboni Disco Network', broadcasterId: 'b_ice_3', arenaId: 'arena_puck' },
      // Same broadcaster b_sky_1 syndicated onto a second silly channel!
      { channelId: 'ch_noodles', sillyName: 'Puck & Noodles Extra', broadcasterId: 'b_sky_1', arenaId: 'arena_puck' }
    ];

    // Active camera slots (each slot is "{channelId}::{broadcasterId}")
    this.activeCameraIds = ['ch_banana::b_sky_1'];
  }

  request(msg) {
    const { action, payload = {} } = msg;

    if (action === 'init' || action === 'enter') {
      this._startLoop();
      this._emitState();
      return;
    }

    if (action === 'add_camera') {
      const allIds = this.channels.map((c) => `${c.channelId}::${c.broadcasterId}`);
      const nextId = allIds.find((id) => !this.activeCameraIds.includes(id));
      if (nextId) {
        this.activeCameraIds.push(nextId);
        this._emitState();
      }
      return;
    }

    if (action === 'remove_camera') {
      if (this.activeCameraIds.length > 1) {
        this.activeCameraIds = this.activeCameraIds.filter((id) => id !== payload.cameraId);
        this._emitState();
      }
      return;
    }

    if (action === 'exit') {
      this._stopLoop();
      this.on({ id: 'exit', data: {} });
    }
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

    for (const a of Object.values(this.arenas)) {
      a.home = shift(a.home);
      a.away = shift(a.away);
      const active = a[a.possession];
      const target = active[Math.floor(Math.random() * active.length)];
      a.ball = { ...target };

      const goalCol = a.possession === 'home' ? 3 : 0;
      a.tail = this._buildTail(a.ball, goalCol);

      const opp = a.possession === 'home' ? 'away' : 'home';
      const att = a[a.possession].filter((p) => p.col === target.col && p.row === target.row).length;
      const def = a[opp].filter((p) => p.col === target.col && p.row === target.row).length;

      if (def > att) {
        a.possession = opp;
      } else if (target.col === goalCol && target.row === 1) {
        a.score[a.possession] += a.sport === 'basketball' ? 2 : 1;
        a.possession = opp;
        a.ball = { col: a.possession === 'home' ? 1 : 2, row: 1 };
      }
    }

    this._emitState();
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

  _renderFeedSvg(slotId) {
    const [channelId, broadcasterId] = slotId.split('::');
    const ch = this.channels.find((c) => c.channelId === channelId && c.broadcasterId === broadcasterId);
    if (!ch) return '';

    const bcast = this.broadcasters[broadcasterId];
    const arena = this.arenas[ch.arenaId];
    const W = 800;
    const H = 520;
    const padX = 60;
    const padY = 54;
    const cellW = (W - padX * 2) / 4;
    const cellH = (H - padY * 2) / 3;

    const theme = {
      football:   { bg: '#07140e', cell: 'rgba(16, 185, 129, 0.08)', stroke: '#134e3a', goal: '#f59e0b', ball: '#00ff66' },
      basketball: { bg: '#18100a', cell: 'rgba(217, 119, 6, 0.10)',  stroke: '#78350f', goal: '#38bdf8', ball: '#fb923c' },
      hockey:     { bg: '#09131c', cell: 'rgba(186, 230, 253, 0.09)', stroke: '#1e3a5f', goal: '#fb7185', ball: '#e2e8f0' }
    }[arena.sport];

    const project = (col, row) => {
      const cx = padX + (col + 0.5) * cellW;
      const cy = padY + (row + 0.5) * cellH;
      if (bcast.angle === 'ISOMETRIC') {
        return {
          x: (cx - W / 2) * 0.88 + (cy - H / 2) * 0.28 + W / 2,
          y: (cy - H / 2) * 0.68 + H / 2 + 22
        };
      }
      return { x: cx, y: cy };
    };

    let zonesSvg = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const isGoal = (c === 0 || c === 3) && r === 1;
        const x = padX + c * cellW;
        const y = padY + r * cellH;
        zonesSvg += `
          <rect data-zone="${c},${r}" x="${x}" y="${y}" width="${cellW}" height="${cellH}"
            fill="${isGoal ? 'rgba(245,158,11,0.16)' : theme.cell}"
            stroke="${isGoal ? theme.goal : theme.stroke}" stroke-width="2" />
          <text x="${x + 10}" y="${y + 20}" fill="#64748b" font-family="monospace" font-size="11">(${c},${r})</text>
        `;
      }
    }

    const ballPt = project(arena.ball.col, arena.ball.row);
    const tailPts = [ballPt, ...arena.tail.map((z) => project(z.col, z.row))]
      .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(' ');

    const renderPlayers = (list, side, color) =>
      list.map((p, idx) => {
        const pt = project(p.col, p.row);
        const offset = idx % 2 === 0 ? -12 : 12;
        return `
          <g data-side="${side}" data-zone="${p.col},${p.row}" transform="translate(${(pt.x + offset).toFixed(1)}, ${(pt.y - 8).toFixed(1)})">
            <circle r="13" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="2.5" />
            <text y="4" text-anchor="middle" fill="${color}" font-family="monospace" font-size="11" font-weight="bold">
              ${side === 'home' ? 'H' : 'A'}
            </text>
          </g>
        `;
      }).join('');

    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" data-camera-id="${slotId}">
        <rect width="${W}" height="${H}" rx="12" fill="${theme.bg}" />
        ${zonesSvg}
        <polyline id="sequence-tail" points="${tailPts}" fill="none" stroke="#7ef9f0"
          stroke-width="4" stroke-dasharray="8 6" stroke-linecap="round" opacity="0.85" />
        ${renderPlayers(arena.home, 'home', '#38bdf8')}
        ${renderPlayers(arena.away, 'away', '#f59e0b')}
        <g id="ball" data-zone="${arena.ball.col},${arena.ball.row}" transform="translate(${ballPt.x.toFixed(1)}, ${(ballPt.y + 12).toFixed(1)})">
          <circle r="9" fill="${theme.ball}" stroke="#080c14" stroke-width="2" />
        </g>
        <g id="camera-hud">
          <rect x="16" y="12" width="430" height="28" rx="6" fill="#070b14" stroke="#1e293b" />
          <circle cx="30" cy="26" r="5" fill="#00ff66" />
          <text x="44" y="30" fill="#7ef9f0" font-family="monospace" font-size="11" font-weight="bold">
            ${ch.sillyName.toUpperCase()} • ${bcast.callSign} (${arena.sport.toUpperCase()})
          </text>
          <text x="${W - 20}" y="30" text-anchor="end" fill="#e2e8f0" font-family="monospace" font-size="14" font-weight="bold">
            HOME ${arena.score.home} : ${arena.score.away} AWAY • T${this.tick}
          </text>
        </g>
      </svg>
    `;
  }

  _emitState() {
    const feeds = this.activeCameraIds.map((cameraId) => ({
      cameraId,
      svg: this._renderFeedSvg(cameraId)
    }));

    this.on({
      id: 'camera_sync',
      data: {
        feeds,
        canAddMore: this.activeCameraIds.length < this.channels.length
      }
    });
  }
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

export { LocalProxy as Proxy };