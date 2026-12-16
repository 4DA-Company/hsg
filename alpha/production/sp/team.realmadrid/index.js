const config = require('./config');
const { Solver } = require('./engine');

new class extends require('./system') {
  constructor() {
    super(config.system);
    const side = config.solver?.side || (this.address.includes('away') ? 'away' : 'home');
    const seed = config.solver?.seed ?? 42;
    this.solver = new Solver(side, seed);
    this.latestArenaState = null;
  }

  onDenied(data) {
    console.error('[TeamSP] denied:', data);
  }

  onGranted(data) {
    console.log('[TeamSP] granted:', data);

    const arenaAddr = this.peers?.arena;
    if (arenaAddr) {
      // 1. Announce readiness to the Arena
      this.notify(this.address, arenaAddr, 'solver_online', {
        status: 'ready',
        side: this.solver.side
      });

      // 2. Subscribe to Arena state_tick events
      this.request(this.address, arenaAddr, 'subscribe', {
        role: 'team',
        name: `Team ${this.solver.side.toUpperCase()}`,
        meta: { side: this.solver.side }
      });
    }
  }

  onResponse(id, packet) {
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};
    if (id === 'subscribe' && data.state) {
      this.latestArenaState = data.state;
    }
  }

  onRequest(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};

    switch (id) {
      case 'check':
        this.response(packet, id, {
          status: 'ok',
          side: this.solver.side,
          hasTarget: this.solver.hasTarget,
          target: this.solver.targetZone,
          time: Date.now()
        });
        break;

      case 'suggest_target': {
        // Direct tactical order from the Team Leader (Gamer Portal)
        this.solver.suggestTarget({ col: data.col, row: data.row });
        const ack = {
          accepted: true,
          side: this.solver.side,
          target: this.solver.targetZone
        };
        this.response(packet, id, ack);
        this.notify(this.address, from, 'target_locked', ack);
        break;
      }

      case 'solve': {
        const state = (data && data.ball) ? data : this.latestArenaState;
        if (!state) return;

        const move = this.solver.step(state);
        this.response(packet, id, move);
        break;
      }

      case 'reset':
        this.solver.clearTarget();
        this.response(packet, id, { reset: true, side: this.solver.side });
        break;
    }
  }

  onEvent(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};

    if (id === 'state_tick') {
      this.latestArenaState = data;
      return;
    }

    if (id === 'suggest_target') {
      this.solver.suggestTarget({ col: data.col, row: data.row });
      this.notify(this.address, from, 'target_locked', {
        accepted: true,
        side: this.solver.side,
        target: this.solver.targetZone
      });
      return;
    }

    if (id === 'match_reset') {
      this.solver.clearTarget();
      this.latestArenaState = data;
    }
  }
};