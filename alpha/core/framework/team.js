'use strict';

const crypto = require('crypto');

/**
 * Abstract base class for all HSG Team Engine Service Points.
 * Encapsulates the 4x3 spatial manifold utilities, gauge-invariant contiguous
 * formation generation, sequence-tail reachability, and playmaker intent handling.
 */
class Team {
  constructor(config = {}) {
    if (new.target === Team) {
      throw new TypeError('Team is an abstract class and cannot be instantiated directly.');
    }

    this.teamId = config.teamId || `team_${crypto.randomBytes(4).toString('hex')}`;
    this.side = config.side === 'away' ? 'away' : 'home'; // 'home' attacks col 3 | 'away' attacks col 0
    this.playmakerTarget = null; // Optional { col, row } suggestion from human playmaker
  }

  // =========================================================================
  // ABSTRACT HOOKS (Must be implemented by concrete solver subclasses)
  // =========================================================================

  get solverName() {
    throw new Error('Subclass must implement getter: solverName');
  }

  /**
   * Computes the optimal tactical move given the current Arena delta/snapshot
   * and optional human playmaker target zone.
   * @param {Object} arenaState - Output of arena.delta() or arena.snapshot()
   * @param {{col:number, row:number}|null} playmakerTarget
   * @returns {{ nextFormation: Array<{col:number, row:number}>, passTarget?: {col:number, row:number}, sequenceTail?: Array<{col:number, row:number}>, shoot?: boolean }}
   */
  computeMove(arenaState, playmakerTarget = null) {
    throw new Error('Subclass must implement: computeMove(arenaState, playmakerTarget)');
  }

  // =========================================================================
  // PLAYMAKER & SP INTERFACE
  // =========================================================================

  /**
   * Registers a human playmaker's suggested next target zone on the 4x3 grid.
   */
  suggestTarget(zone) {
    if (this._inBounds(zone)) {
      this.playmakerTarget = { col: zone.col, row: zone.row };
      return { accepted: true, target: this.playmakerTarget };
    }
    return { accepted: false, reason: 'OUT_OF_BOUNDS' };
  }

  clearTarget() {
    this.playmakerTarget = null;
  }

  /**
   * Main entry point invoked by the Team Service Point on each Arena tick.
   */
  decide(arenaState) {
    const move = this.computeMove(arenaState, this.playmakerTarget);
    // Clear one-shot playmaker suggestion once consumed
    this.playmakerTarget = null;
    return move;
  }

  // =========================================================================
  // INVARIANT 4x3 MANIFOLD & SEQUENCE-TAIL HELPERS
  // =========================================================================

  getGoalCol() {
    return this.side === 'home' ? 3 : 0;
  }

  getOpponentSide() {
    return this.side === 'home' ? 'away' : 'home';
  }

  /**
   * Finds the shortest contiguous sequence tail from startZone to the opponent's goal cell (goalCol, 1).
   */
  findSequenceTail(startZone) {
    const goalZone = { col: this.getGoalCol(), row: 1 };
    const tail = [];
    let curr = { col: startZone.col, row: startZone.row };

    while (curr.col !== goalZone.col || curr.row !== goalZone.row) {
      const nextCol = curr.col + Math.sign(goalZone.col - curr.col);
      const nextRow = curr.row + Math.sign(goalZone.row - curr.row);
      curr = { col: nextCol, row: nextRow };
      tail.push(curr);
    }

    // Ensure non-empty tail even if already on goalZone
    if (tail.length === 0) {
      tail.push(goalZone);
    }
    return tail;
  }

  /**
   * Generates all valid Chebyshev-1 neighbor cells for a given zone.
   */
  getAdjacentZones(zone) {
    const neighbors = [];
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const candidate = { col: zone.col + dc, row: zone.row + dr };
        if (this._inBounds(candidate)) {
          neighbors.push(candidate);
        }
      }
    }
    return neighbors;
  }

  /**
   * Canonical key for gauge-invariant formation comparison (order-independent multiset).
   */
  canonicalKey(formation) {
    return formation
      .map(p => `${p.col}:${p.row}`)
      .sort()
      .join('|');
  }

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
}

// ===========================================================================
// SATPM TEAM ENGINE (Context-Aware SAT Pruning + Multi-Manifold Mechanics)
// ===========================================================================

class SATPMTeam extends Team {
  constructor(config = {}) {
    super(config);
    this.weights = {
      goalProgress: config.goalProgress ?? 3.5,
      playmakerAlignment: config.playmakerAlignment ?? 5.0,
      numericalSuperiority: config.numericalSuperiority ?? 2.8,
      tailClearance: config.tailClearance ?? 2.2,
      leastActionPenalty: config.leastActionPenalty ?? 0.35,
      defensiveOcclusion: config.defensiveOcclusion ?? 3.2
    };
  }

  get solverName() {
    return 'SATPM-4x3-v1';
  }

  computeMove(arenaState, playmakerTarget = null) {
    const myFormation = arenaState.formations[this.side];
    const oppFormation = arenaState.formations[this.getOpponentSide()];
    const rules = arenaState.rules || { playersPerSide: myFormation.length, maxPerZone: 2 };
    const inPossession = arenaState.possession === this.side;
    const sport = arenaState.sport || 'football';

    // 1. SAT Phase: Generate gauge-reduced candidate configurations & prune conflicting states
    const candidates = this._generateSatisfiableFormations(myFormation, rules.maxPerZone, 48);

    let bestAction = null;
    let bestScore = -Infinity;

    for (const candidate of candidates) {
      if (inPossession) {
        // Evaluate holding ball vs. passing to every space-centric occupied square
        const uniqueZones = this._uniqueZones(candidate);

        for (const target of uniqueZones) {
          // Sport-specific SAT clause pruning (e.g., hockey blue-line constraint)
          if (sport === 'hockey' && target.col === this.getGoalCol()) {
            const hasBlueLine = myFormation.some(p => (this.side === 'home' ? p.col >= 2 : p.col <= 1));
            if (!hasBlueLine) continue;
          }

          const attackersAtTarget = this._countAt(candidate, target);
          const defendersAtTarget = this._countAt(oppFormation, target);

          // Prune guaranteed turnovers unless basketball allows +1 double-team tolerance
          const maxDefAllowed = sport === 'basketball' ? attackersAtTarget + 1 : attackersAtTarget;
          if (defendersAtTarget > maxDefAllowed) continue;

          const sequenceTail = this.findSequenceTail(target);
          const shoot = this._shouldShoot(sport, target, attackersAtTarget, defendersAtTarget);

          const action = {
            nextFormation: candidate,
            passTarget: target,
            sequenceTail,
            shoot
          };

          const energy = this._evaluateAttackingManifold(
            myFormation,
            candidate,
            oppFormation,
            target,
            sequenceTail,
            playmakerTarget,
            shoot
          );

          if (energy > bestScore) {
            bestScore = energy;
            bestAction = action;
          }
        }
      } else {
        // Defensive Manifold: Maximize occlusion on opponent ball carrier & predicted sequence tail
        const energy = this._evaluateDefensiveManifold(
          myFormation,
          candidate,
          oppFormation,
          arenaState.ball
        );

        if (energy > bestScore) {
          bestScore = energy;
          bestAction = { nextFormation: candidate };
        }
      }
    }

    // Fallback: stationary hold if all dynamic branches were pruned
    if (!bestAction) {
      const holdFormation = myFormation.map(p => ({ ...p }));
      if (inPossession) {
        const fallbackTarget = holdFormation[0];
        return {
          nextFormation: holdFormation,
          passTarget: fallbackTarget,
          sequenceTail: this.findSequenceTail(fallbackTarget),
          shoot: false
        };
      }
      return { nextFormation: holdFormation };
    }

    return bestAction;
  }

  // =========================================================================
  // SAT CLAUSE PRUNING & SYMMETRY-REDUCED CANDIDATE GENERATION
  // =========================================================================

  _generateSatisfiableFormations(currentFormation, maxPerZone, maxCandidates = 48) {
    const seen = new Set();
    const results = [];

    // Always include the zero-action (stationary) manifold point
    const baseCopy = currentFormation.map(p => ({ ...p }));
    seen.add(this.canonicalKey(baseCopy));
    results.push(baseCopy);

    const n = currentFormation.length;
    const neighborLists = currentFormation.map(p => this.getAdjacentZones(p));

    // Guided stochastic + directional sweep over Chebyshev-1 transitions
    let attempts = 0;
    const maxAttempts = maxCandidates * 12;

    while (results.length < maxCandidates && attempts < maxAttempts) {
      attempts++;
      const candidate = [];
      const counts = new Map();
      let valid = true;

      for (let i = 0; i < n; i++) {
        const options = neighborLists[i];
        // Bias selection toward attacking/defending manifold gradients
        const pick = options[Math.floor(Math.random() * options.length)];
        const key = `${pick.col},${pick.row}`;
        const nextCount = (counts.get(key) || 0) + 1;

        if (nextCount > maxPerZone) {
          valid = false;
          break;
        }
        counts.set(key, nextCount);
        candidate.push(pick);
      }

      if (!valid) continue;

      const canon = this.canonicalKey(candidate);
      if (!seen.has(canon)) {
        seen.add(canon);
        results.push(candidate);
      }
    }

    return results;
  }

  // =========================================================================
  // MULTI-MANIFOLD MECHANICS (MMM) POTENTIAL EVALUATION
  // =========================================================================

  _evaluateAttackingManifold(prevF, nextF, oppF, target, tail, playmakerTarget, shoot) {
    const goalCol = this.getGoalCol();
    const w = this.weights;

    // 1. Goal proximity potential (normalized 0..3)
    const distToGoal = Math.abs(goalCol - target.col);
    const goalTerm = (3 - distToGoal) * w.goalProgress + (shoot ? 4.0 : 0);

    // 2. Human playmaker alignment bonus
    let playmakerTerm = 0;
    if (playmakerTarget) {
      const distToSuggestion = this._chebyshevDist(target, playmakerTarget);
      playmakerTerm = (3 - distToSuggestion) * w.playmakerAlignment;
    }

    // 3. Local numerical superiority at target square
    const attackers = this._countAt(nextF, target);
    const defenders = this._countAt(oppF, target);
    const superiorityTerm = (attackers - defenders) * w.numericalSuperiority;

    // 4. Sequence-tail open-lane clearance (penalize opponent density along tail)
    let tailThreat = 0;
    for (const step of tail) {
      tailThreat += this._countAt(oppF, step);
    }
    const tailTerm = -tailThreat * w.tailClearance;

    // 5. Least-action kinetic displacement penalty
    let actionCost = 0;
    for (let i = 0; i < prevF.length; i++) {
      actionCost += this._chebyshevDist(prevF[i], nextF[i]);
    }
    const actionTerm = -actionCost * w.leastActionPenalty;

    return goalTerm + playmakerTerm + superiorityTerm + tailTerm + actionTerm;
  }

  _evaluateDefensiveManifold(prevF, nextF, oppF, ball) {
    const ownGoalCol = this.side === 'home' ? 0 : 3;
    const w = this.weights;

    // 1. Direct pressure on current ball zone
    const markersOnBall = this._countAt(nextF, ball);
    const ballPressure = markersOnBall * w.defensiveOcclusion;

    // 2. Occlude opponent's forward passing lanes toward our goal
    let laneBlockScore = 0;
    for (const opp of oppF) {
      const dangerWeight = 4 - Math.abs(ownGoalCol - opp.col);
      const ourPresence = this._countAt(nextF, opp);
      laneBlockScore += ourPresence * dangerWeight * 1.1;
    }

    // 3. Protect central goal crease (ownGoalCol, 1)
    const creaseProtection = this._countAt(nextF, { col: ownGoalCol, row: 1 }) * 2.5;

    // 4. Least-action kinetic penalty
    let actionCost = 0;
    for (let i = 0; i < prevF.length; i++) {
      actionCost += this._chebyshevDist(prevF[i], nextF[i]);
    }

    return ballPressure + laneBlockScore + creaseProtection - actionCost * w.leastActionPenalty;
  }

  _shouldShoot(sport, target, attackersCount, defendersCount) {
    const goalCol = this.getGoalCol();
    const dist = Math.abs(goalCol - target.col);
    if (sport === 'basketball') {
      return dist <= 1 && attackersCount >= defendersCount;
    }
    if (sport === 'hockey') {
      return dist <= 1 && attackersCount >= defendersCount;
    }
    return dist === 0;
  }

  _uniqueZones(formation) {
    const seen = new Set();
    const unique = [];
    for (const pos of formation) {
      const key = `${pos.col},${pos.row}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push({ col: pos.col, row: pos.row });
      }
    }
    return unique;
  }
}

module.exports = { Team, SATPMTeam };