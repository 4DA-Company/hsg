class Studio {
  constructor({ callSign = 'SKY-CAM 1', networkName = 'HSG TV', angle = 'TOP_DOWN' } = {}) {
    this.callSign = callSign;
    this.networkName = networkName;
    this.angle = angle;
    this.feeds = new Map(); // arenaAddr -> { arenaAddr, arenaId, sport, svgBase, latestState, updatedAt }
  }

  registerArena(arenaAddr, { arenaId, sport = 'football', svg = '', state = null } = {}) {
    this.feeds.set(arenaAddr, {
      arenaAddr,
      arenaId: arenaId || arenaAddr,
      sport,
      svgBase: svg,
      latestState: state,
      updatedAt: Date.now()
    });
  }

  updateArenaState(arenaAddr, state) {
    const existing = this.feeds.get(arenaAddr) || {
      arenaAddr,
      arenaId: state.arenaId || arenaAddr,
      sport: state.sport || 'football',
      svgBase: ''
    };

    existing.arenaId = state.arenaId || existing.arenaId;
    existing.sport = state.sport || existing.sport;
    existing.latestState = state;
    existing.updatedAt = Date.now();
    this.feeds.set(arenaAddr, existing);
    return existing;
  }

  listChannels() {
    return Array.from(this.feeds.values()).map((f) => ({
      cameraId: `${f.arenaAddr}::${this.callSign}`,
      arenaAddr: f.arenaAddr,
      arenaId: f.arenaId,
      channelName: this.networkName,
      callSign: this.callSign,
      sport: f.sport,
      live: Boolean(f.latestState)
    }));
  }

  /**
   * Renders a full, self-contained SVG frame for the given arena's current state.
   * Includes broadcast HUD, predictive tail (for spectators), players, ball, and ticker.
   */
  renderFrameSvg(arenaAddr, { includeTail = true, targetZone = null } = {}) {
    const feed = this.feeds.get(arenaAddr);
    const state = feed?.latestState;
    const sport = feed?.sport || state?.sport || 'football';
    const arenaId = feed?.arenaId || state?.arenaId || arenaAddr;
    const cameraId = `${arenaAddr}::${this.callSign}`;

    const W = 800;
    const H = 520;
    const padX = 60;
    const padY = 54;
    const cols = 4;
    const rows = 3;
    const cellW = (W - padX * 2) / cols;
    const cellH = (H - padY * 2) / rows;

    const theme = {
      football:   { bg: '#07140e', cell: 'rgba(16, 185, 129, 0.08)', stroke: '#134e3a', goal: '#f59e0b', ball: '#00ff66' },
      basketball: { bg: '#18100a', cell: 'rgba(217, 119, 6, 0.10)',  stroke: '#78350f', goal: '#38bdf8', ball: '#fb923c' },
      hockey:     { bg: '#09131c', cell: 'rgba(186, 230, 253, 0.09)', stroke: '#1e3a5f', goal: '#fb7185', ball: '#e2e8f0' }
    }[sport] || { bg: '#07140e', cell: 'rgba(16, 185, 129, 0.08)', stroke: '#134e3a', goal: '#f59e0b', ball: '#00ff66' };

    const project = (col, row) => {
      const cx = padX + (col + 0.5) * cellW;
      const cy = padY + (row + 0.5) * cellH;
      if (this.angle === 'ISOMETRIC') {
        return {
          x: Math.round((cx - W / 2) * 0.88 + (cy - H / 2) * 0.28 + W / 2),
          y: Math.round((cy - H / 2) * 0.68 + H / 2 + 22)
        };
      }
      return { x: Math.round(cx), y: Math.round(cy) };
    };

    // 1. Field Zones
    let zonesSvg = '';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const isGoal = (c === 0 || c === 3) && r === 1;
        const x = padX + c * cellW;
        const y = padY + r * cellH;
        const pt = project(c, r);
        zonesSvg += `
          <rect data-zone="${c},${r}" data-cx="${pt.x}" data-cy="${pt.y}"
            x="${x}" y="${y}" width="${cellW}" height="${cellH}"
            fill="${isGoal ? 'rgba(245,158,11,0.16)' : theme.cell}"
            stroke="${isGoal ? theme.goal : theme.stroke}" stroke-width="2" />
          <text x="${x + 10}" y="${y + 20}" fill="#64748b" font-family="monospace" font-size="11">(${c},${r})</text>
        `;
      }
    }

    // 2. Dynamic Entities (if state has arrived from Arena SP)
    let tailSvg = '';
    let targetSvg = '';
    let playersSvg = '';
    let ballSvg = '';
    let scoreText = 'WAITING FOR ARENA FEED...';
    let tickerText = `${this.networkName.toUpperCase()} • ${this.callSign} STANDBY`;
    let tickerTone = '#7ef9f0';

    if (state) {
      scoreText = `HOME ${state.score.home} : ${state.score.away} AWAY • T${state.tick}`;

      if (state.event?.text) {
        tickerText = state.event.text;
        tickerTone = state.event.tone || '#00ff66';
      } else {
        tickerText = `${this.networkName.toUpperCase()} • POSSESSION: ${state.possession.toUpperCase()}`;
      }

      if (includeTail && Array.isArray(state.tail) && state.tail.length > 0 && state.ball) {
        const pts = [project(state.ball.col, state.ball.row), ...state.tail.map((z) => project(z.col, z.row))]
          .map((p) => `${p.x},${p.y}`)
          .join(' ');
        tailSvg = `<polyline points="${pts}" fill="none" stroke="#7ef9f0" stroke-width="4" stroke-dasharray="8 6" stroke-linecap="round" opacity="0.85" />`;
      }

      if (targetZone) {
        const tPt = project(targetZone.col, targetZone.row);
        targetSvg = `
          <g transform="translate(${tPt.x}, ${tPt.y})">
            <circle r="26" fill="none" stroke="#00ff66" stroke-width="2" stroke-dasharray="5 4" />
            <circle r="4" fill="#00ff66" />
          </g>
        `;
      }

      const renderSide = (list = [], label, color) =>
        list.map((p, idx) => {
          const pt = project(p.col, p.row);
          const dx = idx % 2 === 0 ? -13 : 13;
          return `
            <g transform="translate(${pt.x + dx}, ${pt.y - 8})">
              <circle r="13" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="2.5" />
              <text y="4" text-anchor="middle" fill="${color}" font-family="monospace" font-size="11" font-weight="bold">${label}</text>
            </g>
          `;
        }).join('');

      playersSvg = renderSide(state.home, 'H', '#38bdf8') + renderSide(state.away, 'A', '#f59e0b');

      if (state.ball) {
        const bPt = project(state.ball.col, state.ball.row);
        ballSvg = `
          <g transform="translate(${bPt.x}, ${bPt.y + 12})">
            <circle r="9" fill="${theme.ball}" stroke="#080c14" stroke-width="2" />
          </g>
        `;
      }
    }

    const headerTitle = `${this.networkName.toUpperCase()} • ${this.callSign} (${sport.toUpperCase()})`;

    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"
           data-camera-id="${cameraId}" data-arena-id="${arenaId}" data-ball-color="${theme.ball}">
        <rect width="${W}" height="${H}" rx="12" fill="${theme.bg}" />
        ${zonesSvg}
        <g id="layer-tail">${tailSvg}</g>
        <g id="layer-target">${targetSvg}</g>
        <g id="layer-players">${playersSvg}</g>
        <g id="layer-ball">${ballSvg}</g>
        <g id="camera-hud">
          <rect x="16" y="12" width="440" height="28" rx="6" fill="#070b14" stroke="#1e293b" />
          <circle cx="30" cy="26" r="5" fill="#00ff66" />
          <text x="44" y="30" fill="#7ef9f0" font-family="monospace" font-size="11" font-weight="bold">${headerTitle}</text>
          <text id="hud-score" x="${W - 20}" y="30" text-anchor="end" fill="#e2e8f0" font-family="monospace" font-size="14" font-weight="bold">${scoreText}</text>
        </g>
        <g id="broadcast-ticker">
          <rect x="60" y="${H - 36}" width="${W - 120}" height="24" rx="5" fill="#070b14" stroke="#1e293b" />
          <text x="74" y="${H - 20}" fill="${tickerTone}" font-family="monospace" font-size="11" font-weight="bold">${tickerText}</text>
        </g>
      </svg>
    `;
  }
}

module.exports = { Studio };