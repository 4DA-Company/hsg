'use strict';

const { FootballArena } = require('framework/arena');
const { SATPMTeam } = require('framework/team');
const { SpectatorSeat, TournamentPromoter } = require('framework/market');
const { LivePressRoom, TacticalCommentator } = require('framework/press');

function runSimulation() {
  console.log('=== 1. INITIALIZING HIGH-STAKE GAMING (HSG) SERVICE POINTS ===\n');

  // 1. Promoter SP (Tournament & Escrow Authority)
  const promoter = new TournamentPromoter({
    promoterId: 'promoter_nordic_01',
    tournamentName: 'MAYA 4x3 Champions Cup',
    minEntryFee: 25,
    currency: 'USDC'
  });

  // 2. Team Engine SPs (SATPM Solvers)
  const homeTeam = new SATPMTeam({ teamId: 'team_uppsala_satpm', side: 'home' });
  const awayTeam = new SATPMTeam({ teamId: 'team_kyiv_satpm', side: 'away' });

  promoter.registerTeam({ teamId: homeTeam.teamId, solverName: homeTeam.solverName, entryFee: 50 });
  promoter.registerTeam({ teamId: awayTeam.teamId, solverName: awayTeam.solverName, entryFee: 50 });
  promoter.addSponsor('sponsor_qnx_edge', 200, { banner: 'Powered by QNX & MAYA' });

  // 3. Arena SP (4x3 Football Manifold)
  const arena = new FootballArena({
    arenaId: 'arena_stockholm_01',
    maxTicks: 16
  });

  promoter.scheduleMatch({
    matchId: 'match_semifinal_A',
    arenaId: arena.arenaId,
    homeTeamId: homeTeam.teamId,
    awayTeamId: awayTeam.teamId,
    round: 'SEMIFINAL'
  });

  // 4. PressRoom SP & Accredited Commentator
  const pressRoom = new LivePressRoom({
    pressRoomId: 'press_global_01',
    arenaId: arena.arenaId,
    networkName: 'HSG Tactical TV'
  });
  const analyst = new TacticalCommentator({
    commentatorId: 'comm_ai_01',
    handle: 'SATURN-Voice'
  });
  pressRoom.accreditCommentator(analyst);
  arena.registerSubscriber(pressRoom.pressRoomId, 'PRESS_ROOM');

  // 5. Tradable Seat SPs
  const vipSeat = new SpectatorSeat({
    seatId: 'seat_vip_01',
    arenaId: arena.arenaId,
    section: 'SKYBOX_A',
    row: 1,
    number: 7
  });
  const generalSeat = new SpectatorSeat({
    seatId: 'seat_gen_14',
    arenaId: arena.arenaId,
    section: 'NORTH_STAND',
    row: 4,
    number: 14
  });

  // Promoter issues primary seat leases to Fan Alice and Fan Charlie
  const lease1 = promoter.issueSeatLease({
    seatId: vipSeat.seatId,
    arenaId: arena.arenaId,
    buyerId: 'fan_alice',
    ticketPrice: 20,
    validThroughRound: 'FINALS'
  });
  vipSeat.bindLease(lease1.lease);

  const lease2 = promoter.issueSeatLease({
    seatId: generalSeat.seatId,
    arenaId: arena.arenaId,
    buyerId: 'fan_charlie',
    ticketPrice: 10,
    validThroughRound: 'FINALS'
  });
  generalSeat.bindLease(lease2.lease);

  arena.registerSubscriber(vipSeat.seatId, 'SEAT');
  arena.registerSubscriber(generalSeat.seatId, 'SEAT');
  pressRoom.subscribeSeat(vipSeat.seatId);
  pressRoom.subscribeSeat(generalSeat.seatId);

  console.log('Promoter Escrow Pool:', promoter.escrowBalance, promoter.currency);
  console.log('VIP Seat Owner:', vipSeat.ownerId, '| Valid Through:', vipSeat.validThroughRound);

  // =========================================================================
  // 2. START MATCH & RUN REAL-TIME TICK LOOP
  // =========================================================================
  console.log('\n=== 2. STARTING LIVE 4x3 MATCH LOOP ===\n');

  const initialSnapshot = arena.start();
  pressRoom.ingestArenaDelta(initialSnapshot);

  for (let t = 1; t <= arena.maxTicks; t++) {
    // Human playmaker clicks a target region every 3 ticks to guide attacking flow
    if (t % 3 === 1) {
      const suggestedZone = arena.possession === 'home'
        ? { col: Math.min(3, arena.ball.col + 1), row: 1 }
        : { col: Math.max(0, arena.ball.col - 1), row: 1 };

      if (arena.possession === 'home') {
        homeTeam.suggestTarget(suggestedZone);
      } else {
        awayTeam.suggestTarget(suggestedZone);
      }
    }

    // Both Team Engine SPs compute contiguous formations & sequence tails
    const currentState = arena.snapshot();
    const homeMove = homeTeam.decide(currentState);
    const awayMove = awayTeam.decide(currentState);

    arena.submitMove('home', homeMove);
    arena.submitMove('away', awayMove);

    // Arena resolves simultaneous moves & multicasts signed delta
    const delta = arena.step();
    const broadcast = pressRoom.ingestArenaDelta(delta);
    vipSeat.ingestArenaDelta(delta);
    generalSeat.ingestArenaDelta(delta);

    // Log key tick telemetry & commentary
    const ev = delta.lastEvent;
    console.log(
      `[Tick ${String(delta.tick).padStart(2, '0')}] ` +
      `Ball:(${delta.ball.col},${delta.ball.row}) | ` +
      `Poss:${delta.possession.padEnd(4)} | ` +
      `Event:${ev.type.padEnd(15)} | ` +
      `Score ${delta.score.home}-${delta.score.away} | ` +
      `Hash:${delta.stateHash}`
    );

    if (broadcast.feed.commentary.length > 0) {
      for (const line of broadcast.feed.commentary) {
        console.log(`   🎙️  [${line.handle}]: "${line.text}"`);
      }
    }
    if (broadcast.feed.replayFrames.length > 0) {
      console.log(`   📼 Instant Replay Attached (${broadcast.feed.replayFrames.length} frames buffered)`);
    }

    // =======================================================================
    // 3. MID-MATCH SECONDARY SEAT MARKET TRADE (AT TICK 8)
    // =======================================================================
    if (t === 8) {
      console.log('\n--- 🎟️  SECONDARY SEAT MARKET EVENT (TICK 8) ---');
      const listing = vipSeat.listForSale('fan_alice', 45);
      console.log('1. Seat Listed:', listing);

      if (listing.ok) {
        const policy = vipSeat.getMarketPolicy();
        const royalty = Number(((listing.askPrice * policy.royaltyBps) / 10000).toFixed(4));

        // Promoter re-signs seat lease & collects royalty into tournament escrow
        const auth = promoter.authorizeSecondaryTransfer({
          seatId: vipSeat.seatId,
          newOwnerId: 'fan_bob',
          royaltyAmount: royalty
        });

        if (auth.ok) {
          const tradeResult = vipSeat.executeTrade({
            buyerId: 'fan_bob',
            paymentReceipt: { amount: 45, txRef: 'usdc_tx_9981' },
            newLeaseSignature: auth.signature
          });
          console.log('2. Trade Settled:', tradeResult.trade);
          console.log('3. Updated Promoter Escrow:', promoter.escrowBalance, promoter.currency);
        }
      }
      console.log('----------------------------------------------\n');
    }
  }

  // =========================================================================
  // 4. TOURNAMENT FINAL SETTLEMENT
  // =========================================================================
  console.log('\n=== 3. FINAL TOURNAMENT ESCROW SETTLEMENT ===\n');
  const finalScore = arena.score;
  const championId = finalScore.home >= finalScore.away ? homeTeam.teamId : awayTeam.teamId;
  const runnerUpId = championId === homeTeam.teamId ? awayTeam.teamId : homeTeam.teamId;

  const settlement = promoter.settleTournament(championId, runnerUpId);
  console.log(JSON.stringify(settlement, null, 2));
}

runSimulation();