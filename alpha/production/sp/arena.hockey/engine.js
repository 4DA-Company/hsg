// arena/engine.js
class Engine {
  constructor({ arenaId = 'arena_footy', sport = 'football' } = {}) {
    this.arenaId = arenaId;
    this.sport = sport;
    this.cols = 4;
    this.rows = 3;
    this.teamSize = 5;

    this.stagedMoves = { home: null, away: null };
    this.reset();
  }

  reset() {
    this.tick = 0;
    this.possession = 'home';
    this.score = { home: 0, away: 0 };
    this.ball = { col: 1, row: 1 };
    this.home = [
      { col: 0, row: 1 },
      { col: 1, row: 0 },
      { col: 1, row: 1 },
      { col: 1, row: 2 },
      { col: 2, row: 1 }
    ];
    this.away = [
      { col: 3, row: 1 },
      { col: 2, row: 0 },
      { col: 2, row: 1 },
      { col: 2, row: 2 },
      { col: 1, row: 1 }
    ];
    this.tail = this._buildTail(this.ball, 3);
    this.lastEvent = {
      type: 'kickoff',
      text: `${this.sport.toUpperCase()} ARENA ONLINE • KICKOFF`,
      tone: '#7ef9f0'
    };
    this.stagedMoves = { home: null, away: null };
  }

  /**
   * Stages a move response received from a Solver SP (e.g., QNX/QEMU node).
   */
  stageMove(side, move) {
    if (side !== 'home' && side !== 'away') return false;
    if (!move || !Array.isArray(move.nextFormation)) return false;
    this.stagedMoves[side] = move;
    return true;
  }

  /**
   * Advances the match by one discrete tick, enforcing L_inf <= 1 continuity,
   * possession challenges, and goal scoring.
   */
  step() {
    this.tick += 1;
    this.lastEvent = null;

    // 1. Apply contiguous formation updates (from Solver SP or local fallback)
    this.home = this._applyFormation(this.home, this.stagedMoves.home?.nextFormation);
    this.away = this._applyFormation(this.away, this.stagedMoves.away?.nextFormation);

    // 2. Resolve ball movement from the possessing side's Solver move
    const activeMove = this.stagedMoves[this.possession];
    const activeTeam = this[this.possession];
    let target;

    if (activeMove && activeMove.hasBallAction && activeMove.nextBall) {
      target = this._clampZone(activeMove.nextBall);
    } else {
      const pick = activeTeam[Math.floor(Math.random() * activeTeam.length)];
      target = { col: pick.col, row: pick.row };
    }

    this.ball = { ...target };

    // Clear staged moves after consuming this tick
    this.stagedMoves = { home: null, away: null };

    // 3. Evaluate contested zone (turnover vs. goal vs. progression)
    const goalCol = this.possession === 'home' ? 3 : 0;
    const opp = this.possession === 'home' ? 'away' : 'home';

    const attackers = this._countAt(this[this.possession], target);
    const defenders = this._countAt(this[opp], target);

    if (defenders > attackers) {
      this.possession = opp;
      this.lastEvent = {
        type: 'turnover',
        text: `TURNOVER AT (${target.col},${target.row}) • ${opp.toUpperCase()} INTERCEPTS`,
        tone: '#fb7185'
      };
    } else if (target.col === goalCol && target.row === 1) {
      const pts = this.sport === 'basketball' ? 2 : 1;
      this.score[this.possession] += pts;
      this.lastEvent = {
        type: 'goal',
        text: `GOAL! ${this.possession.toUpperCase()} SCORES (+${pts}) • ${this.score.home} - ${this.score.away}`,
        tone: '#00ff66'
      };
      this.possession = opp;
      this.ball = { col: this.possession === 'home' ? 1 : 2, row: 1 };
    }

    // 4. Recompute predictive sequence tail toward active goal
    const nextGoalCol = this.possession === 'home' ? 3 : 0;
    this.tail = this._buildTail(this.ball, nextGoalCol);

    return this.getBroadcastState();
  }

  /**
   * Minimal state sent to Solver SPs and Player portals (no broadcast tails).
   */
  getSolverState() {
    return {
      arenaId: this.arenaId,
      sport: this.sport,
      tick: this.tick,
      possession: this.possession,
      ball: { ...this.ball },
      home: this.home.map((z) => ({ ...z })),
      away: this.away.map((z) => ({ ...z })),
      score: { ...this.score }
    };
  }

  /**
   * Full state broadcast to Broadcaster / Spectator portals.
   */
  getBroadcastState() {
    return {
      ...this.getSolverState(),
      tail: this.tail.map((z) => ({ ...z })),
      event: this.lastEvent
    };
  }

  /**
   * Generates the static 4x3 arena SVG stage mounted once by portals.
   */
  buildStaticSvg(cameraId = `${this.arenaId}::sky1`, angle = 'TOP_DOWN') {
    const W = 800;
    const H = 520;
    const padX = 60;
    const padY = 54;
    const cellW = (W - padX * 2) / this.cols;
    const cellH = (H - padY * 2) / this.rows;

    const theme = {
      football:   { bg: '#07140e', cell: 'rgba(16, 185, 129, 0.08)', stroke: '#134e3a', goal: '#f59e0b', ball: '#00ff66' },
      basketball: { bg: '#18100a', cell: 'rgba(217, 119, 6, 0.10)',  stroke: '#78350f', goal: '#38bdf8', ball: '#fb923c' },
      hockey:     { bg: '#09131c', cell: 'rgba(186, 230, 253, 0.09)', stroke: '#1e3a5f', goal: '#fb7185', ball: '#e2e8f0' }
    }[this.sport] || { bg: '#07140e', cell: 'rgba(16, 185, 129, 0.08)', stroke: '#134e3a', goal: '#f59e0b', ball: '#00ff66' };

    const project = (col, row) => {
      const cx = padX + (col + 0.5) * cellW;
      const cy = padY + (row + 0.5) * cellH;
      if (angle === 'ISOMETRIC') {
        return {
          x: Math.round((cx - W / 2) * 0.88 + (cy - H / 2) * 0.28 + W / 2),
          y: Math.round((cy - H / 2) * 0.68 + H / 2 + 22)
        };
      }
      return { x: Math.round(cx), y: Math.round(cy) };
    };

    let zonesSvg = '';
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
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

    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"
           data-camera-id="${cameraId}" data-ball-color="${theme.ball}">
        <rect width="${W}" height="${H}" rx="12" fill="${theme.bg}" />
        ${zonesSvg}
        <g id="layer-tail"></g>
        <g id="layer-target"></g>
        <g id="layer-players"></g>
        <g id="layer-ball"></g>
        <g id="camera-hud">
          <rect x="16" y="12" width="430" height="28" rx="6" fill="#070b14" stroke="#1e293b" />
          <circle cx="30" cy="26" r="5" fill="#00ff66" />
          <text x="44" y="30" fill="#7ef9f0" font-family="monospace" font-size="11" font-weight="bold">
            ${this.arenaId.toUpperCase()} • ${this.sport.toUpperCase()}
          </text>
          <text id="hud-score" x="${W - 20}" y="30" text-anchor="end" fill="#e2e8f0" font-family="monospace" font-size="14" font-weight="bold"></text>
        </g>
      </svg>
    `;
  }

  _clampZone(z) {
    return {
      col: Math.max(0, Math.min(this.cols - 1, Number(z.col) || 0)),
      row: Math.max(0, Math.min(this.rows - 1, Number(z.row) || 0))
    };
  }

  _applyFormation(currentList, proposedList) {
    return currentList.map((cur, idx) => {
      const prop = proposedList?.[idx];
      if (!prop) {
        return this._clampZone({
          col: cur.col + (Math.floor(Math.random() * 3) - 1),
          row: cur.row + (Math.floor(Math.random() * 3) - 1)
        });
      }
      const clamped = this._clampZone(prop);
      // Enforce contiguous manifold step: |dc| <= 1 and |dr| <= 1
      const dc = Math.max(-1, Math.min(1, clamped.col - cur.col));
      const dr = Math.max(-1, Math.min(1, clamped.row - cur.row));
      return { col: cur.col + dc, row: cur.row + dr };
    });
  }

  _countAt(list, z) {
    let count = 0;
    for (const p of list) {
      if (p.col === z.col && p.row === z.row) count += 1;
    }
    return count;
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
}

module.exports = { Engine };