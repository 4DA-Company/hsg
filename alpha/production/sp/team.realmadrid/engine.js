// solver.js
const COLS = 4;
const ROWS = 3;
const TEAM_SIZE = 5;

class Solver {
  constructor(side = 'home', seed = 42) {
    this.side = side === 'away' ? 'away' : 'home';
    this.hasTarget = false;
    this.targetZone = { col: this.side === 'home' ? 3 : 0, row: 1 };
    this.rngState = (seed >>> 0) || 0xA5A51234;
  }

  suggestTarget(target) {
    if (!target) return;
    this.targetZone = {
      col: this._clamp(Number(target.col) || 0, 0, COLS - 1),
      row: this._clamp(Number(target.row) || 0, 0, ROWS - 1)
    };
    this.hasTarget = true;
  }

  clearTarget() {
    this.hasTarget = false;
  }

  step(state) {
    const move = {
      nextFormation: new Array(TEAM_SIZE),
      nextBall: { col: state.ball.col, row: state.ball.row },
      hasBallAction: false
    };

    const myTeam = this.side === 'home' ? state.home : state.away;
    const oppTeam = this.side === 'home' ? state.away : state.home;
    const goal = { col: this.side === 'home' ? 3 : 0, row: 1 };

    // Determine primary attractor: Playmaker target if set, else goal (when in possession) or ball
    const attractor = this.hasTarget
      ? this.targetZone
      : (state.possession === this.side ? goal : state.ball);

    // 1. Compute contiguous next positions (L_inf <= 1) for all 5 agents
    for (let i = 0; i < TEAM_SIZE; i += 1) {
      const cur = myTeam[i];
      let best = { col: cur.col, row: cur.row };
      let bestScore = -100000;

      // Role specialization: index 0 anchors defensive line near own goal
      const localGoal = i === 0
        ? { col: this.side === 'home' ? 0 : 3, row: 1 }
        : attractor;

      for (let dc = -1; dc <= 1; dc += 1) {
        for (let dr = -1; dr <= 1; dr += 1) {
          const nc = cur.col + dc;
          const nr = cur.row + dr;
          if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) {
            continue;
          }

          const cand = { col: nc, row: nr };
          const dist = Math.abs(cand.col - localGoal.col) + Math.abs(cand.row - localGoal.row);
          const oppDensity = this._countAt(oppTeam, cand);
          const friendDensity = this._countAt(move.nextFormation, cand, i);

          // Potential function: advance toward attractor, avoid crowding & heavy defense
          let score = -dist * 20 - oppDensity * 8 - friendDensity * 10;

          // Tiny deterministic tie-breaker so agents fan out across rows
          score += (this._xorshift32() & 0x03);

          if (score > bestScore) {
            bestScore = score;
            best = cand;
          }
        }
      }

      move.nextFormation[i] = best;
    }

    // 2. If in possession, select optimal pass / shot destination
    if (state.possession === this.side) {
      move.hasBallAction = true;
      let bestPass = { ...move.nextFormation[0] };
      let bestPassScore = -100000;

      for (let i = 0; i < TEAM_SIZE; i += 1) {
        const z = move.nextFormation[i];
        const att = this._countAt(move.nextFormation, z);
        const def = this._countAt(oppTeam, z);
        const distGoal = Math.abs(z.col - goal.col) + Math.abs(z.row - goal.row);

        let pScore = (att - def) * 30 - distGoal * 18;

        // Immediate goal shot bonus if uncontested
        if (z.col === goal.col && z.row === goal.row && att > def) {
          pScore += 200;
        }

        // Strong bonus for human Playmaker's suggested zone
        if (this.hasTarget && z.col === this.targetZone.col && z.row === this.targetZone.row) {
          pScore += 90;
        }

        if (pScore > bestPassScore) {
          bestPassScore = pScore;
          bestPass = { col: z.col, row: z.row };
        }
      }

      move.nextBall = bestPass;

      // Consume one-shot Playmaker suggestion once executed
      if (this.hasTarget) {
        this.hasTarget = false;
      }
    }

    return move;
  }

  _clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  _countAt(list, z, limit = TEAM_SIZE) {
    let count = 0;
    for (let i = 0; i < limit; i += 1) {
      const item = list[i];
      if (item && item.col === z.col && item.row === z.row) {
        count += 1;
      }
    }
    return count;
  }

  _xorshift32() {
    let x = this.rngState >>> 0;
    if (x === 0) x = 0x9E3779B9;
    x ^= (x << 13) >>> 0;
    x ^= x >>> 17;
    x ^= (x << 5) >>> 0;
    this.rngState = x >>> 0;
    return this.rngState;
  }
}

module.exports = {
  Solver,
  COLS,
  ROWS,
  TEAM_SIZE
};