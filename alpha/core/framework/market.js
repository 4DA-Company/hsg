'use strict';

const crypto = require('crypto');

// ===========================================================================
// ABSTRACT SEAT BASE CLASS (Tradable Spectator & Secondary Market Node)
// ===========================================================================

class Seat {
  constructor(config = {}) {
    if (new.target === Seat) {
      throw new TypeError('Seat is an abstract class and cannot be instantiated directly.');
    }

    this.seatId = config.seatId || `seat_${crypto.randomBytes(4).toString('hex')}`;
    this.arenaId = config.arenaId || null;
    this.section = config.section || 'GENERAL';
    this.row = config.row ?? 1;
    this.number = config.number ?? 1;

    // Ownership & cryptographic lease issued by Promoter
    this.ownerId = config.ownerId || null;
    this.leaseToken = config.leaseToken || null;
    this.validThroughRound = config.validThroughRound || 'FINALS';

    // Secondary market order book state
    this.forSale = false;
    this.askPrice = 0;
    this.currency = config.currency || 'USDC';
    this.tradeLocked = false; // Locked dynamically during live critical plays
    this.tradeHistory = [];

    // Telemetry buffer from Arena SP
    this.latestDelta = null;
    this.lastVerifiedHash = null;
  }

  // =========================================================================
  // ABSTRACT HOOKS (Must be implemented by concrete Seat subclasses)
  // =========================================================================

  get seatTier() {
    throw new Error('Subclass must implement getter: seatTier');
  }

  /**
   * Computes dynamic valuation or royalty/fee rules for secondary trades.
   * @returns {{ royaltyBps: number, minPrice: number }}
   */
  getMarketPolicy() {
    throw new Error('Subclass must implement: getMarketPolicy()');
  }

  /**
   * Transforms a raw Arena delta into a tier-specific spectator view (camera angle, telemetry depth).
   */
  renderTelemetryView(arenaDelta) {
    throw new Error('Subclass must implement: renderTelemetryView(arenaDelta)');
  }

  // =========================================================================
  // LEASE BINDING & TELEMETRY INGESTION
  // =========================================================================

  bindLease(lease) {
    if (!lease || !lease.ownerId || !lease.signature) {
      return { ok: false, reason: 'INVALID_LEASE_PAYLOAD' };
    }
    this.arenaId = lease.arenaId;
    this.ownerId = lease.ownerId;
    this.leaseToken = lease.signature;
    this.validThroughRound = lease.validThroughRound || this.validThroughRound;
    return { ok: true, seatId: this.seatId, ownerId: this.ownerId };
  }

  ingestArenaDelta(delta) {
    if (!this.leaseToken || !this.ownerId) {
      return { ok: false, reason: 'UNLICENSED_SEAT' };
    }
    if (this.arenaId && delta.arenaId !== this.arenaId) {
      return { ok: false, reason: 'ARENA_MISMATCH' };
    }

    // Automatically freeze secondary transfers during active goal/shot resolution ticks
    this.tradeLocked = delta.status === 'LIVE' && delta.lastEvent && delta.lastEvent.type === 'GOAL';

    this.latestDelta = delta;
    this.lastVerifiedHash = delta.stateHash;
    return {
      ok: true,
      seatId: this.seatId,
      view: this.renderTelemetryView(delta)
    };
  }

  // =========================================================================
  // SECONDARY MARKET LISTING & ATOMIC OWNERSHIP TRANSFER
  // =========================================================================

  listForSale(sellerId, askPrice) {
    if (sellerId !== this.ownerId) {
      return { ok: false, reason: 'NOT_SEAT_OWNER' };
    }
    if (this.tradeLocked) {
      return { ok: false, reason: 'SEAT_TRADE_LOCKED' };
    }
    const policy = this.getMarketPolicy();
    if (typeof askPrice !== 'number' || askPrice < policy.minPrice) {
      return { ok: false, reason: 'BELOW_MINIMUM_PRICE', minPrice: policy.minPrice };
    }

    this.forSale = true;
    this.askPrice = askPrice;
    return {
      ok: true,
      seatId: this.seatId,
      sellerId,
      askPrice: this.askPrice,
      currency: this.currency
    };
  }

  cancelListing(sellerId) {
    if (sellerId !== this.ownerId) {
      return { ok: false, reason: 'NOT_SEAT_OWNER' };
    }
    this.forSale = false;
    this.askPrice = 0;
    return { ok: true, seatId: this.seatId };
  }

  /**
   * Executes an atomic ownership transfer once payment settlement is confirmed.
   */
  executeTrade({ buyerId, paymentReceipt, newLeaseSignature }) {
    if (!this.forSale) {
      return { ok: false, reason: 'SEAT_NOT_LISTED' };
    }
    if (this.tradeLocked) {
      return { ok: false, reason: 'SEAT_TRADE_LOCKED' };
    }
    if (!buyerId || buyerId === this.ownerId) {
      return { ok: false, reason: 'INVALID_BUYER' };
    }
    if (!paymentReceipt || paymentReceipt.amount < this.askPrice) {
      return { ok: false, reason: 'INSUFFICIENT_SETTLEMENT' };
    }

    const policy = this.getMarketPolicy();
    const royaltyAmount = Number(((this.askPrice * policy.royaltyBps) / 10000).toFixed(4));
    const sellerProceeds = Number((this.askPrice - royaltyAmount).toFixed(4));
    const previousOwner = this.ownerId;

    this.ownerId = buyerId;
    this.leaseToken = newLeaseSignature || crypto.randomBytes(16).toString('hex');
    this.forSale = false;
    const settledPrice = this.askPrice;
    this.askPrice = 0;

    const record = {
      seatId: this.seatId,
      from: previousOwner,
      to: buyerId,
      price: settledPrice,
      royaltyAmount,
      sellerProceeds,
      currency: this.currency,
      tick: this.latestDelta ? this.latestDelta.tick : 0,
      timestamp: Date.now()
    };
    this.tradeHistory.push(record);

    return { ok: true, trade: record };
  }

  toJSON() {
    return {
      seatId: this.seatId,
      tier: this.seatTier,
      arenaId: this.arenaId,
      section: this.section,
      row: this.row,
      number: this.number,
      ownerId: this.ownerId,
      validThroughRound: this.validThroughRound,
      forSale: this.forSale,
      askPrice: this.askPrice,
      currency: this.currency,
      tradeLocked: this.tradeLocked,
      lastVerifiedHash: this.lastVerifiedHash
    };
  }
}

// ===========================================================================
// ABSTRACT PROMOTER BASE CLASS (Tournament, Ticketing & Escrow Authority)
// ===========================================================================

class Promoter {
  constructor(config = {}) {
    if (new.target === Promoter) {
      throw new TypeError('Promoter is an abstract class and cannot be instantiated directly.');
    }

    this.promoterId = config.promoterId || `promoter_${crypto.randomBytes(4).toString('hex')}`;
    this.tournamentName = config.tournamentName || 'HSG Open Cup';
    this.currency = config.currency || 'USDC';
    this.signingSecret = config.signingSecret || crypto.randomBytes(32).toString('hex');

    this.registeredTeams = new Map(); // teamId -> { teamId, side, paidEntry }
    this.issuedLeases = new Map();    // seatId -> lease record
    this.matches = [];                // { matchId, arenaId, homeTeamId, awayTeamId, status, winnerId }
    this.escrowBalance = 0;
    this.sponsors = [];
  }

  // =========================================================================
  // ABSTRACT HOOKS (Must be implemented by concrete Promoter subclasses)
  // =========================================================================

  get promoterFormat() {
    throw new Error('Subclass must implement getter: promoterFormat');
  }

  /**
   * Defines prize split percentages (must sum to 1.0).
   * @returns {{ champion: number, runnerUp: number, promoterFee: number }}
   */
  getPrizeDistribution() {
    throw new Error('Subclass must implement: getPrizeDistribution()');
  }

  /**
   * Validates team eligibility before admitting into the tournament bracket.
   * @returns {{ eligible: boolean, reason?: string }}
   */
  validateTeamEntry(teamRegistration) {
    throw new Error('Subclass must implement: validateTeamEntry(teamRegistration)');
  }

  // =========================================================================
  // TEAM ADMISSION, TICKETING & LEASE ISSUANCE
  // =========================================================================

  registerTeam(teamRegistration) {
    const check = this.validateTeamEntry(teamRegistration);
    if (!check.eligible) {
      return { ok: false, reason: check.reason };
    }

    const entryFee = teamRegistration.entryFee || 0;
    this.escrowBalance += entryFee;
    this.registeredTeams.set(teamRegistration.teamId, {
      teamId: teamRegistration.teamId,
      solverName: teamRegistration.solverName || 'unknown',
      entryFee,
      eliminated: false
    });

    return {
      ok: true,
      promoterId: this.promoterId,
      teamId: teamRegistration.teamId,
      escrowBalance: this.escrowBalance
    };
  }

  addSponsor(sponsorId, contributionAmount, bannerMetadata = {}) {
    if (contributionAmount <= 0) {
      return { ok: false, reason: 'INVALID_CONTRIBUTION' };
    }
    this.escrowBalance += contributionAmount;
    const entry = { sponsorId, contributionAmount, bannerMetadata, addedAt: Date.now() };
    this.sponsors.push(entry);
    return { ok: true, escrowBalance: this.escrowBalance, sponsor: entry };
  }

  /**
   * Issues a cryptographically signed seat lease for an arena and collects primary ticket revenue.
   */
  issueSeatLease({ seatId, arenaId, buyerId, ticketPrice = 0, validThroughRound = 'FINALS' }) {
    if (!seatId || !arenaId || !buyerId) {
      return { ok: false, reason: 'MISSING_LEASE_FIELDS' };
    }

    this.escrowBalance += ticketPrice;
    const signature = this._signPayload({
      promoterId: this.promoterId,
      seatId,
      arenaId,
      ownerId: buyerId,
      validThroughRound
    });

    const lease = {
      promoterId: this.promoterId,
      seatId,
      arenaId,
      ownerId: buyerId,
      validThroughRound,
      ticketPrice,
      signature,
      issuedAt: Date.now()
    };

    this.issuedLeases.set(seatId, lease);
    return { ok: true, lease };
  }

  /**
   * Re-signs a seat lease upon secondary-market resale and credits promoter royalty to escrow.
   */
  authorizeSecondaryTransfer({ seatId, newOwnerId, royaltyAmount = 0 }) {
    const existing = this.issuedLeases.get(seatId);
    if (!existing) {
      return { ok: false, reason: 'UNKNOWN_SEAT_LEASE' };
    }

    this.escrowBalance += royaltyAmount;
    const signature = this._signPayload({
      promoterId: this.promoterId,
      seatId,
      arenaId: existing.arenaId,
      ownerId: newOwnerId,
      validThroughRound: existing.validThroughRound
    });

    const updated = {
      ...existing,
      ownerId: newOwnerId,
      signature,
      transferredAt: Date.now()
    };
    this.issuedLeases.set(seatId, updated);
    return { ok: true, signature };
  }

  // =========================================================================
  // MATCH SCHEDULING & ESCROW SETTLEMENT
  // =========================================================================

  scheduleMatch({ matchId, arenaId, homeTeamId, awayTeamId, round = 'QUALIFIER' }) {
    if (!this.registeredTeams.has(homeTeamId) || !this.registeredTeams.has(awayTeamId)) {
      return { ok: false, reason: 'UNREGISTERED_TEAM' };
    }

    const match = {
      matchId: matchId || `match_${crypto.randomBytes(3).toString('hex')}`,
      arenaId,
      homeTeamId,
      awayTeamId,
      round,
      status: 'SCHEDULED',
      winnerId: null
    };
    this.matches.push(match);
    return { ok: true, match };
  }

  settleTournament(championTeamId, runnerUpTeamId) {
    if (!this.registeredTeams.has(championTeamId) || !this.registeredTeams.has(runnerUpTeamId)) {
      return { ok: false, reason: 'INVALID_FINALISTS' };
    }

    const dist = this.getPrizeDistribution();
    const pool = this.escrowBalance;
    const payouts = {
      champion: { teamId: championTeamId, amount: Number((pool * dist.champion).toFixed(4)) },
      runnerUp: { teamId: runnerUpTeamId, amount: Number((pool * dist.runnerUp).toFixed(4)) },
      promoter: { promoterId: this.promoterId, amount: Number((pool * dist.promoterFee).toFixed(4)) },
      currency: this.currency
    };

    this.escrowBalance = 0;
    return { ok: true, tournamentName: this.tournamentName, payouts };
  }

  _signPayload(obj) {
    return crypto
      .createHmac('sha256', this.signingSecret)
      .update(JSON.stringify(obj))
      .digest('hex');
  }

  toJSON() {
    return {
      promoterId: this.promoterId,
      format: this.promoterFormat,
      tournamentName: this.tournamentName,
      currency: this.currency,
      escrowBalance: this.escrowBalance,
      teamCount: this.registeredTeams.size,
      issuedSeatCount: this.issuedLeases.size,
      sponsors: this.sponsors.length,
      matches: this.matches
    };
  }
}

// ===========================================================================
// CONCRETE SUBCLASSES (Ready-to-Use Defaults)
// ===========================================================================

class SpectatorSeat extends Seat {
  get seatTier() { return 'STANDARD_SPECTATOR'; }

  getMarketPolicy() {
    return { royaltyBps: 500, minPrice: 1 }; // 5% promoter royalty on secondary resales
  }

  renderTelemetryView(delta) {
    return {
      seatId: this.seatId,
      tick: delta.tick,
      sport: delta.sport,
      score: delta.score,
      ball: delta.ball,
      formations: delta.formations,
      lastEvent: delta.lastEvent
    };
  }
}

class TournamentPromoter extends Promoter {
  constructor(config = {}) {
    super(config);
    this.minEntryFee = config.minEntryFee ?? 10;
  }

  get promoterFormat() { return 'KNOCKOUT_CUP'; }

  getPrizeDistribution() {
    return { champion: 0.70, runnerUp: 0.20, promoterFee: 0.10 };
  }

  validateTeamEntry(teamRegistration) {
    if (!teamRegistration || !teamRegistration.teamId) {
      return { eligible: false, reason: 'MISSING_TEAM_ID' };
    }
    if ((teamRegistration.entryFee || 0) < this.minEntryFee) {
      return { eligible: false, reason: 'INSUFFICIENT_ENTRY_FEE' };
    }
    return { eligible: true };
  }
}

module.exports = {
  Seat,
  SpectatorSeat,
  Promoter,
  TournamentPromoter
};