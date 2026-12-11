'use strict';

const crypto = require('crypto');

/**
 * Abstract base class for all 4x3 High-Stake Gaming (HSG) Arenas.
 * Enforces the topological manifold, gauge-invariant contiguity, sequence-tail
 * reachability, deterministic tick resolution, and state hashing.
 */
class Arena {
  constructor(config = {}) {
    if (new.target === Arena) {
      throw new TypeError('Arena is an abstract class and cannot be instantiated directly.');
    }

    this.arenaId = config.arenaId || `arena_${crypto.randomBytes(4).toString('hex')}`;
    this.grid = { cols: 4, rows: 3 }; // Cols 0..3 (goal-to-goal), Rows 0..2 (sideline-to-sideline)
    this.tick = 0;
    this.status = 'IDLE'; // IDLE | LIVE | PAUSED | FINISHED
    this.maxTicks = config.maxTicks || 120;
    this.possession = config.initialPossession || 'home'; // 'home' -> col 3 | 'away' -> col 0
    this.score = { home: 0, away: 0 };

    const defaults = this.initialFormations();
    this.formations = {
      home: config.homeFormation || defaults.home,
      away: config.awayFormation || defaults.away
    };
    this.ball = config.initialBall || this.initialBall(this.possession);

    this.pendingMoves = { home: null, away: null };
    this.subscribers = [];
    this.lastEvent = null;
    this.stateHash = '';

    this._refreshHash();
  }

  // =========================================================================
  // ABSTRACT HOOKS (Must be implemented by concrete sport subclasses)
  // =========================================================================

  get sportName() {
    throw new Error('Subclass must implement getter: sportName');
  }

  /** @returns {{ playersPerSide: number, maxPerZone: number, [key: string]: any }} */
  get rules() {
    throw new Error('Subclass must implement getter: rules');
  }

  /** @returns {{ home: Array<{col:number, row:number}>, away: Array<{col:number, row:number}> }} */
  initialFormations() {
    throw new Error('Subclass must implement: initialFormations()');
  }

  /** @returns {{ col: number, row: number }} */
  initialBall(kickoffSide) {
    throw new Error('Subclass must implement: initialBall(kickoffSide)');
  }

  /**
   * Optional sport-specific move validation (e.g., offside, shot clock, zone restrictions).
   * @returns {{ valid: boolean, reason?: string }}
   */
  validateSportConstraints(side, move) {
    return { valid: true };
  }

  /**
   * Determines whether the attacking pass succeeds or is intercepted in the target zone.
   * @returns {boolean} true if pass completes, false if intercepted/turnover
   */
  resolvePossessionContest(target, attackersCount, defendersCount, move) {
    throw new Error('Subclass must implement: resolvePossessionContest(...)');
  }

  /**
   * Determines whether the current ball state and move result in a goal/score.
   * @returns {{ scored: boolean, points?: number }}
   */
  checkGoalScored(side, ball, move) {
    throw new Error('Subclass must implement: checkGoalScored(...)');
  }

  // =========================================================================
  // INVARIANT LIFECYCLE & SUBSCRIPTION ENGINE
  // =========================================================================

  start() {
    this.status = 'LIVE';
    this.lastEvent = { type: 'MATCH_START', tick: this.tick };
    this._refreshHash();
    return this.snapshot();
  }

  registerSubscriber(spId, role = 'SEAT') {
    if (!this.subscribers.find(s => s.spId === spId)) {
      this.subscribers.push({ spId, role, joinedAtTick: this.tick });
    }
    return { ok: true, arenaId: this.arenaId, spId, role };
  }

  unregisterSubscriber(spId) {
    this.subscribers = this.subscribers.filter(s => s.spId !== spId);
    return { ok: true, spId };
  }

  // =========================================================================
  // MOVE SUBMISSION & TICK RESOLUTION
  // =========================================================================

  submitMove(side, move) {
    if (this.status !== 'LIVE') {
      return { accepted: false, reason: 'ARENA_NOT_LIVE' };
    }
    if (side !== 'home' && side !== 'away') {
      return { accepted: false, reason: 'INVALID_SIDE' };
    }

    const baseCheck = this._validateTopologicalMove(side, move);
    if (!baseCheck.valid) {
      return { accepted: false, reason: baseCheck.reason };
    }

    const sportCheck = this.validateSportConstraints(side, move);
    if (!sportCheck.valid) {
      return { accepted: false, reason: sportCheck.reason };
    }

    this.pendingMoves[side] = move;
    return { accepted: true, side, tick: this.tick };
  }

  step() {
    if (this.status !== 'LIVE') {
      return { ok: false, reason: 'ARENA_NOT_LIVE' };
    }

    this.tick += 1;
    const defenderSide = this.possession === 'home' ? 'away' : 'home';

    if (this.pendingMoves.home) {
      this.formations.home = this.pendingMoves.home.nextFormation;
    }
    if (this.pendingMoves.away) {
      this.formations.away = this.pendingMoves.away.nextFormation;
    }

    const attackerMove = this.pendingMoves[this.possession];
    let event = { type: 'TICK_HOLD', tick: this.tick, possession: this.possession };

    if (attackerMove && attackerMove.passTarget) {
      const target = attackerMove.passTarget;
      const attackersInTarget = this._countAt(this.formations[this.possession], target);
      const defendersInTarget = this._countAt(this.formations[defenderSide], target);

      this.ball = { col: target.col, row: target.row };

      const passCompleted = this.resolvePossessionContest(
        target,
        attackersInTarget,
        defendersInTarget,
        attackerMove
      );

      if (!passCompleted) {
        this.possession = defenderSide;
        event = {
          type: 'INTERCEPTION',
          tick: this.tick,
          by: defenderSide,
          zone: { ...this.ball }
        };
      } else {
        const goalResult = this.checkGoalScored(this.possession, this.ball, attackerMove);
        if (goalResult.scored) {
          const scorer = this.possession;
          this.score[scorer] += goalResult.points || 1;
          this._resetAfterScore(defenderSide);
          event = {
            type: 'GOAL',
            tick: this.tick,
            scorer,
            points: goalResult.points || 1,
            score: { ...this.score }
          };
        } else {
          event = {
            type: 'PASS_COMPLETED',
            tick: this.tick,
            by: this.possession,
            zone: { ...this.ball },
            tailLength: (attackerMove.sequenceTail || []).length
          };
        }
      }
    }

    this.pendingMoves = { home: null, away: null };
    this.lastEvent = event;

    if (this.tick >= this.maxTicks) {
      this.status = 'FINISHED';
      this.lastEvent = {
        type: 'MATCH_END',
        tick: this.tick,
        finalScore: { ...this.score }
      };
    }

    this._refreshHash();
    return this.delta();
  }

  // =========================================================================
  // INVARIANT TOPOLOGICAL VALIDATION (4x3 Manifold + Gauge Symmetry)
  // =========================================================================

  _validateTopologicalMove(side, move) {
    const currentFormation = this.formations[side];
    const rules = this.rules;

    if (!move || !Array.isArray(move.nextFormation)) {
      return { valid: false, reason: 'MISSING_FORMATION' };
    }
    if (move.nextFormation.length !== rules.playersPerSide) {
      return { valid: false, reason: 'INVALID_ROSTER_COUNT' };
    }

    const counts = new Map();
    for (const pos of move.nextFormation) {
      if (!this._inBounds(pos)) {
        return { valid: false, reason: 'OUT_OF_BOUNDS' };
      }
      const key = `${pos.col},${pos.row}`;
      const nextCount = (counts.get(key) || 0) + 1;
      if (nextCount > rules.maxPerZone) {
        return { valid: false, reason: 'ZONE_CAPACITY_EXCEEDED' };
      }
      counts.set(key, nextCount);
    }

    if (!this._isContiguousTransition(currentFormation, move.nextFormation)) {
      return { valid: false, reason: 'NON_CONTIGUOUS_SHIFT' };
    }

    if (this.possession === side && move.passTarget) {
      if (!this._inBounds(move.passTarget)) {
        return { valid: false, reason: 'INVALID_PASS_TARGET' };
      }
      if (this._countAt(move.nextFormation, move.passTarget) === 0) {
        return { valid: false, reason: 'NO_RECEIVER_IN_TARGET_ZONE' };
      }
      if (!this._isValidSequenceTail(side, move.passTarget, move.sequenceTail)) {
        return { valid: false, reason: 'INVALID_SEQUENCE_TAIL' };
      }
    }

    return { valid: true };
  }

  _isContiguousTransition(fromList, toList) {
    const n = fromList.length;
    const used = new Array(n).fill(false);

    const backtrack = (idx) => {
      if (idx === n) return true;
      for (let j = 0; j < n; j++) {
        if (!used[j] && this._chebyshevDist(fromList[idx], toList[j]) <= 1) {
          used[j] = true;
          if (backtrack(idx + 1)) return true;
          used[j] = false;
        }
      }
      return false;
    };

    return backtrack(0);
  }

  _isValidSequenceTail(side, startZone, tail) {
    if (!Array.isArray(tail) || tail.length === 0) return false;
    const targetGoalCol = side === 'home' ? 3 : 0;

    let prev = startZone;
    for (const step of tail) {
      if (!this._inBounds(step) || this._chebyshevDist(prev, step) > 1) {
        return false;
      }
      prev = step;
    }
    return prev.col === targetGoalCol;
  }

  _resetAfterScore(kickoffSide) {
    this.possession = kickoffSide;
    this.ball = this.initialBall(kickoffSide);
    this.formations = this.initialFormations();
  }

  // =========================================================================
  // HELPERS & SERIALIZATION
  // =========================================================================

  _inBounds(pos) {
    return pos && Number.isInteger(pos.col) && Number.isInteger(pos.row) &&
      pos.col >= 0 && pos.col < 4 && pos.row >= 0 && pos.row < 3;
  }

  _chebyshevDist(a, b) {
    return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
  }

  _countAt(formation, zone) {
    return formation.reduce((acc, p) => (p.col === zone.col && p.row === zone.row ? acc + 1 : acc), 0);
  }

  _refreshHash() {
    const payload = JSON.stringify({
      arenaId: this.arenaId,
      sport: this.sportName,
      tick: this.tick,
      possession: this.possession,
      ball: this.ball,
      score: this.score,
      formations: this.formations
    });
    this.stateHash = crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
  }

  delta() {
    return {
      arenaId: this.arenaId,
      sport: this.sportName,
      tick: this.tick,
      status: this.status,
      possession: this.possession,
      ball: { ...this.ball },
      score: { ...this.score },
      formations: {
        home: this.formations.home.map(p => ({ ...p })),
        away: this.formations.away.map(p => ({ ...p }))
      },
      lastEvent: this.lastEvent ? { ...this.lastEvent } : null,
      stateHash: this.stateHash
    };
  }

  snapshot() {
    return {
      ...this.delta(),
      rules: { ...this.rules },
      grid: { ...this.grid },
      maxTicks: this.maxTicks,
      subscribers: this.subscribers.map(s => ({ ...s }))
    };
  }

  toJSON() {
    return this.snapshot();
  }
}

// ===========================================================================
// CONCRETE SUBCLASS EXAMPLES
// ===========================================================================

class FootballArena extends Arena {
  get sportName() { return 'football'; }
  get rules() { return { playersPerSide: 5, maxPerZone: 2 }; }

  initialFormations() {
    return {
      home: [{ col: 0, row: 1 }, { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 1 }],
      away: [{ col: 3, row: 1 }, { col: 2, row: 0 }, { col: 2, row: 1 }, { col: 2, row: 2 }, { col: 1, row: 1 }]
    };
  }

  initialBall(kickoffSide) {
    return { col: kickoffSide === 'home' ? 1 : 2, row: 1 };
  }

  resolvePossessionContest(target, attackersCount, defendersCount) {
    return attackersCount > 0 && attackersCount >= defendersCount;
  }

  checkGoalScored(side, ball) {
    const goalCol = side === 'home' ? 3 : 0;
    return { scored: ball.col === goalCol && ball.row === 1, points: 1 };
  }
}

class BasketballArena extends Arena {
  get sportName() { return 'basketball'; }
  get rules() { return { playersPerSide: 5, maxPerZone: 3, threePointColDist: 2 }; }

  initialFormations() {
    return {
      home: [{ col: 1, row: 0 }, { col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 0 }, { col: 2, row: 2 }],
      away: [{ col: 2, row: 0 }, { col: 2, row: 1 }, { col: 2, row: 2 }, { col: 3, row: 1 }, { col: 1, row: 1 }]
    };
  }

  initialBall(kickoffSide) {
    return { col: kickoffSide === 'home' ? 0 : 3, row: 1 };
  }

  resolvePossessionContest(target, attackersCount, defendersCount) {
    // Basketball allows tighter double-team receptions if an attacker occupies the zone
    return attackersCount > 0 && defendersCount <= attackersCount + 1;
  }

  checkGoalScored(side, ball, move) {
    const basketCol = side === 'home' ? 3 : 0;
    const dist = Math.abs(basketCol - ball.col);
    if (ball.col === basketCol && ball.row === 1) {
      return { scored: true, points: 2 };
    }
    if (move.shoot && dist === 1) {
      return { scored: true, points: 3 }; // 3-point shot from outside the key
    }
    return { scored: false };
  }
}

class HockeyArena extends Arena {
  get sportName() { return 'hockey'; }
  get rules() { return { playersPerSide: 5, maxPerZone: 2, shotRangeCols: 1 }; }

  initialFormations() {
    return {
      // 1-2-2 hockey forecheck / neutral-zone trap alignment
      home: [
        { col: 0, row: 1 },
        { col: 1, row: 0 }, { col: 1, row: 2 },
        { col: 2, row: 0 }, { col: 2, row: 2 }
      ],
      away: [
        { col: 3, row: 1 },
        { col: 2, row: 0 }, { col: 2, row: 2 },
        { col: 1, row: 0 }, { col: 1, row: 2 }
      ]
    };
  }

  initialBall(kickoffSide) {
    // Center-ice faceoff circle
    return { col: kickoffSide === 'home' ? 1 : 2, row: 1 };
  }

  validateSportConstraints(side, move) {
    // Prevent offside / icing: if passing into the opponent's end-zone column,
    // at least one teammate must have already established blue-line presence (col >= 2 for home, col <= 1 for away)
    if (this.possession === side && move.passTarget) {
      const offensiveEndCol = side === 'home' ? 3 : 0;
      if (move.passTarget.col === offensiveEndCol) {
        const currentFormation = this.formations[side];
        const hasBlueLinePresence = currentFormation.some(p =>
          side === 'home' ? p.col >= 2 : p.col <= 1
        );
        if (!hasBlueLinePresence) {
          return { valid: false, reason: 'HOCKEY_OFFSIDE_NO_BLUELINE_SUPPORT' };
        }
      }
    }
    return { valid: true };
  }

  resolvePossessionContest(target, attackersCount, defendersCount) {
    // Board battles & tight puck control: attackers retain possession if present and not outnumbered
    return attackersCount > 0 && attackersCount >= defendersCount;
  }

  checkGoalScored(side, ball, move) {
    const goalCol = side === 'home' ? 3 : 0;
    const distToGoal = Math.abs(goalCol - ball.col);

    // 1. Direct crease/slot penetration into center goal cell
    if (ball.col === goalCol && ball.row === 1) {
      return { scored: true, points: 1 };
    }

    // 2. Point / slot slapshot from 1 column out if shooting lane is uncontested
    if (move.shoot && distToGoal === 1) {
      const defenderSide = side === 'home' ? 'away' : 'home';
      const attackersInZone = this._countAt(this.formations[side], ball);
      const defendersInZone = this._countAt(this.formations[defenderSide], ball);
      if (attackersInZone >= defendersInZone) {
        return { scored: true, points: 1 };
      }
    }

    return { scored: false };
  }
}

module.exports = { Arena, FootballArena, BasketballArena, HockeyArena };