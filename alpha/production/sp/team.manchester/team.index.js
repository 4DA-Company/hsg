const config = require('./config');
const { Solver } = require('./engine');

new class extends require('./system') {
  constructor() {
    super(config.system);
    const side = config.solver?.side || (this.address.includes('away') ? 'away' : 'home');
    const seed = config.solver?.seed ?? 42;
    this.solver = new Solver(side, seed);
  }

  onDenied(data) {
    console.log('denied', data);
  }

  onGranted(data) {
    console.log('granted', data);

    // Notify configured peers (e.g., Arena SP) that this Solver SP is online
    for (const peerAddr of Object.values(this.peers || {})) {
      if (peerAddr) {
        this.notify(this.address, peerAddr, 'solver_online', {
          status: 'ready',
          side: this.solver.side
        });
      }
    }
  }

  onResponse(id, packet) {
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};
    console.log('response', id, data);
  }

  onRequest(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};
    console.log('request', id, 'from', from);

    switch (id) {
      case 'check':
        this.response(packet, id, {
          status: 'ok',
          side: this.solver.side,
          time: Date.now()
        });
        break;

      case 'suggest_target':
        this.solver.suggestTarget({ col: data.col, row: data.row });
        this.response(packet, id, {
          accepted: true,
          side: this.solver.side,
          target: this.solver.targetZone
        });
        break;

      case 'solve': {
        const move = this.solver.step(data);
        this.response(packet, id, move);
        break;
      }

      case 'reset':
        this.solver.clearTarget();
        this.response(packet, id, {
          reset: true,
          side: this.solver.side
        });
        break;
    }
  }

  onEvent(id, packet) {
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};
    console.log('event', id, data);

    if (id === 'suggest_target') {
      this.solver.suggestTarget({ col: data.col, row: data.row });
    } else if (id === 'match_reset') {
      this.solver.clearTarget();
    }
  }
};