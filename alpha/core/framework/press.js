'use strict';

const crypto = require('crypto');

// ===========================================================================
// SUPPORTING BASE CLASS: BROADCAST FEED PACKET
// ===========================================================================

class BroadcastFeed {
  constructor({ pressRoomId, arenaId, tick, sport, score, analytics, commentary, replayFrames = [] }) {
    this.feedId = `feed_${crypto.randomBytes(4).toString('hex')}`;
    this.pressRoomId = pressRoomId;
    this.arenaId = arenaId;
    this.tick = tick;
    this.sport = sport;
    this.score = score;
    this.analytics = analytics;
    this.commentary = commentary; // Array of { commentatorId, handle, text, emotion, tick }
    this.replayFrames = replayFrames;
    this.timestamp = Date.now();
  }

  toJSON() {
    return {
      feedId: this.feedId,
      pressRoomId: this.pressRoomId,
      arenaId: this.arenaId,
      tick: this.tick,
      sport: this.sport,
      score: this.score,
      analytics: this.analytics,
      commentary: this.commentary,
      replayFrames: this.replayFrames,
      timestamp: this.timestamp
    };
  }
}

// ===========================================================================
// ABSTRACT COMMENTATOR BASE CLASS (Human Broadcaster or AI Analyst)
// ===========================================================================

class Commentator {
  constructor(config = {}) {
    if (new.target === Commentator) {
      throw new TypeError('Commentator is an abstract class and cannot be instantiated directly.');
    }

    this.commentatorId = config.commentatorId || `comm_${crypto.randomBytes(4).toString('hex')}`;
    this.handle = config.handle || 'Analyst';
    this.language = config.language || 'en';
  }

  get commentatorRole() {
    throw new Error('Subclass must implement getter: commentatorRole');
  }

  /**
   * Produces a commentary entry for the current tick, or null if staying silent.
   * @param {Object} delta - Current Arena state delta
   * @param {Array<Object>} history - Rolling window of recent Arena deltas
   * @param {Object} analytics - Computed spatial metrics from PressRoom
   * @returns {{ text: string, emotion?: string } | null}
   */
  generateCommentary(delta, history, analytics) {
    throw new Error('Subclass must implement: generateCommentary(delta, history, analytics)');
  }

  toJSON() {
    return {
      commentatorId: this.commentatorId,
      handle: this.handle,
      role: this.commentatorRole,
      language: this.language
    };
  }
}

// ===========================================================================
// ABSTRACT PRESSROOM BASE CLASS (Media, Telemetry Analytics & Replay Hub)
// ===========================================================================

class PressRoom {
  constructor(config = {}) {
    if (new.target === PressRoom) {
      throw new TypeError('PressRoom is an abstract class and cannot be instantiated directly.');
    }

    this.pressRoomId = config.pressRoomId || `press_${crypto.randomBytes(4).toString('hex')}`;
    this.arenaId = config.arenaId || null;
    this.networkName = config.networkName || 'HSG Global Broadcast';
    this.maxHistoryFrames = config.maxHistoryFrames || 20;

    this.commentators = new Map(); // commentatorId -> Commentator instance
    this.seatSubscribers = new Set(); // Connected Seat SP IDs receiving commentary feeds
    this.history = []; // Rolling buffer of Arena deltas for instant replay
    this.feedLog = []; // Recent BroadcastFeed packets
  }

  // =========================================================================
  // ABSTRACT HOOKS (Must be implemented by concrete PressRoom subclasses)
  // =========================================================================

  get broadcastTier() {
    throw new Error('Subclass must implement getter: broadcastTier');
  }

  /**
   * Computes real-time tactical analytics from the current 4x3 manifold state and history.
   * @returns {Object}
   */
  computeSpatialAnalytics(delta, history) {
    throw new Error('Subclass must implement: computeSpatialAnalytics(delta, history)');
  }

  /**
   * Determines whether the current event warrants attaching an instant-replay clip.
   * @returns {Array<Object>} Slice of history frames for replay (empty if none)
   */
  selectReplayClip(delta, history) {
    throw new Error('Subclass must implement: selectReplayClip(delta, history)');
  }

  // =========================================================================
  // ACCREDITATION & SUBSCRIBER MANAGEMENT
  // =========================================================================

  accreditCommentator(commentator) {
    if (!(commentator instanceof Commentator)) {
      return { ok: false, reason: 'INVALID_COMMENTATOR_INSTANCE' };
    }
    this.commentators.set(commentator.commentatorId, commentator);
    return { ok: true, pressRoomId: this.pressRoomId, commentator: commentator.toJSON() };
  }

  removeCommentator(commentatorId) {
    this.commentators.delete(commentatorId);
    return { ok: true, commentatorId };
  }

  subscribeSeat(seatId) {
    this.seatSubscribers.add(seatId);
    return { ok: true, pressRoomId: this.pressRoomId, seatId };
  }

  unsubscribeSeat(seatId) {
    this.seatSubscribers.delete(seatId);
    return { ok: true, seatId };
  }

  // =========================================================================
  // TELEMETRY INGESTION & BROADCAST PIPELINE
  // =========================================================================

  ingestArenaDelta(delta) {
    if (!delta || (this.arenaId && delta.arenaId !== this.arenaId)) {
      return { ok: false, reason: 'ARENA_MISMATCH' };
    }
    if (!this.arenaId) {
      this.arenaId = delta.arenaId;
    }

    // Push frame into rolling replay buffer
    this.history.push(delta);
    if (this.history.length > this.maxHistoryFrames) {
      this.history.shift();
    }

    const analytics = this.computeSpatialAnalytics(delta, this.history);
    const replayFrames = this.selectReplayClip(delta, this.history);

    // Collect commentary from all accredited commentators
    const commentary = [];
    for (const commentator of this.commentators.values()) {
      const entry = commentator.generateCommentary(delta, this.history, analytics);
      if (entry && entry.text) {
        commentary.push({
          commentatorId: commentator.commentatorId,
          handle: commentator.handle,
          role: commentator.commentatorRole,
          text: entry.text,
          emotion: entry.emotion || 'NEUTRAL',
          tick: delta.tick
        });
      }
    }

    const feed = new BroadcastFeed({
      pressRoomId: this.pressRoomId,
      arenaId: delta.arenaId,
      tick: delta.tick,
      sport: delta.sport,
      score: { ...delta.score },
      analytics,
      commentary,
      replayFrames
    });

    this.feedLog.push(feed);
    if (this.feedLog.length > 50) {
      this.feedLog.shift();
    }

    return {
      ok: true,
      recipients: Array.from(this.seatSubscribers),
      feed: feed.toJSON()
    };
  }

  toJSON() {
    return {
      pressRoomId: this.pressRoomId,
      tier: this.broadcastTier,
      arenaId: this.arenaId,
      networkName: this.networkName,
      commentators: Array.from(this.commentators.values()).map(c => c.toJSON()),
      subscribedSeats: this.seatSubscribers.size,
      bufferedFrames: this.history.length
    };
  }
}

// ===========================================================================
// CONCRETE SUBCLASSES (Ready-to-Use Defaults)
// ===========================================================================

class TacticalCommentator extends Commentator {
  get commentatorRole() {
    return 'AI_TACTICAL_ANALYST';
  }

  generateCommentary(delta, history, analytics) {
    const ev = delta.lastEvent;
    if (!ev) return null;

    if (ev.type === 'MATCH_START') {
      return { text: `Kickoff in ${delta.sport}! Both engines lock onto the 4x3 manifold.`, emotion: 'EXCITED' };
    }
    if (ev.type === 'GOAL') {
      return {
        text: `GOAL for ${ev.scorer.toUpperCase()}! Sequence tail completed cleanly. Score is now ${delta.score.home}-${delta.score.away}.`,
        emotion: 'HYPE'
      };
    }
    if (ev.type === 'INTERCEPTION') {
      return {
        text: `Turnover at (${ev.zone.col},${ev.zone.row})! ${ev.by.toUpperCase()} collapsed the passing lane and severed the tail.`,
        emotion: 'TENSE'
      };
    }
    if (ev.type === 'PASS_COMPLETED' && ev.tailLength === 1) {
      return {
        text: `Dangerous progression by ${ev.by.toUpperCase()} into (${ev.zone.col},${ev.zone.row})—one step from the goal!`,
        emotion: 'TENSE'
      };
    }
    if (ev.type === 'MATCH_END') {
      return {
        text: `Full time! Final score: Home ${delta.score.home} - Away ${delta.score.away}.`,
        emotion: 'EXCITED'
      };
    }
    return null;
  }
}

class LivePressRoom extends PressRoom {
  get broadcastTier() {
    return 'OFFICIAL_LIVE_BROADCAST';
  }

  computeSpatialAnalytics(delta) {
    // Compute territorial control across the 4x3 grid (home attacks col 3, away attacks col 0)
    const homeDepth = delta.formations.home.reduce((sum, p) => sum + p.col, 0) / delta.formations.home.length;
    const awayDepth = delta.formations.away.reduce((sum, p) => sum + (3 - p.col), 0) / delta.formations.away.length;

    const totalDepth = homeDepth + awayDepth || 1;
    return {
      territorialControl: {
        homePct: Math.round((homeDepth / totalDepth) * 100),
        awayPct: Math.round((awayDepth / totalDepth) * 100)
      },
      ballZone: { ...delta.ball },
      possession: delta.possession
    };
  }

  selectReplayClip(delta, history) {
    // Attach the last 4 frames whenever a GOAL or INTERCEPTION occurs
    if (delta.lastEvent && (delta.lastEvent.type === 'GOAL' || delta.lastEvent.type === 'INTERCEPTION')) {
      return history.slice(-4);
    }
    return [];
  }
}

module.exports = {
  BroadcastFeed,
  Commentator,
  TacticalCommentator,
  PressRoom,
  LivePressRoom
};