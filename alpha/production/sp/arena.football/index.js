const config = require('./config');
const { Engine } = require('./engine');
const { Host } = require('./host');

const system = new class extends require('./system') {
  constructor() {
    super(config.system);
    this.engine = new Engine(config.match);
    this.hosting = new Host(this);
    this.loopTimer = null;
  }

  onDenied(data) {
    console.error('[ArenaSP] denied:', data);
  }

  onGranted(data) {
    console.log('[ArenaSP] granted:', data);
    this._startSimulationLoop();
  }

  onResponse(id, packet) {
    const from = packet.peering.from;
    const payload = JSON.parse(packet.transformer.data);

    if (id === 'solve') {
      const side = this._resolveSideForAddress(from);
      if (side) {
        this.engine.stageMove(side, payload);
      }
    }
  }

  onRequest(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};

    switch (id) {
      case 'check':
        this.response(packet, id, {
          status: 'ok',
          arenaId: this.engine.arenaId,
          sport: this.engine.sport,
          tick: this.engine.tick,
          subscribers: this.hosting.count,
          time: Date.now()
        });
        break;

case 'subscribe': {
        const role = data.role || 'broadcaster';
        const entry = this.hosting.subscribe(from, {
          role,
          name: data.name || from,
          meta: data.meta || {}
        });

        const cameraId = data.cameraId || `${this.engine.arenaId}::${from}`;
        const angle = data.angle || data.meta?.angle || 'TOP_DOWN';
        const initialState = role === 'player'
          ? this.engine.getSolverState()
          : this.engine.getBroadcastState();

        this.response(packet, id, {
          subscribed: true,
          entry,
          arenaId: this.engine.arenaId,
          cameraId,
          svg: this.engine.buildStaticSvg(cameraId, angle),
          state: initialState
        });

        // Immediately notify the new subscriber via event:state_tick
        this.notify(this.address, from, 'state_tick', initialState);

        this.hosting.broadcast('registry_updated', {
          action: 'subscribed',
          entry,
          subscribers: this.hosting.list()
        });
        break;
      }
      case 'unsubscribe': {
        const removed = this.hosting.unsubscribe(from);
        this.response(packet, id, { unsubscribed: removed, address: from });

        if (removed) {
          this.hosting.broadcast('registry_updated', {
            action: 'unsubscribed',
            address: from,
            subscribers: this.hosting.list()
          });
        }
        break;
      }

      case 'list': {
        // Portals query request:list (optionally { role: 'broadcaster' | 'commentator' | 'promoter' | 'arbiter' })
        const list = this.hosting.list(data.role || null);
        this.response(packet, id, {
          arenaId: this.engine.arenaId,
          sport: this.engine.sport,
          role: data.role || 'all',
          subscribers: list
        });
        break;
      }

      case 'suggest_target': {
        const side = data.side || this._resolveSideForAddress(from) || 'home';
        const solverAddr = side === 'away' ? this.peers?.solverAway : this.peers?.solverHome;
        if (solverAddr) {
          this.notify(this.address, solverAddr, 'suggest_target', {
            col: data.col,
            row: data.row
          });
        }
        this.response(packet, id, { accepted: true, side });
        break;
      }

      case 'reset':
        this.engine.reset();
        this.hosting.broadcast('match_reset', this.engine.getBroadcastState());
        this.response(packet, id, { reset: true, tick: this.engine.tick });
        break;
    }
  }

  onEvent(id, packet) {
    const from = packet.peering.from;
    const data = packet.transformer.data ? JSON.parse(packet.transformer.data) : {};

    if (id === 'solver_online') {
      console.log(`[ArenaSP] Solver online: ${from}`);
    } else if (id === 'suggest_target') {
      const side = data.side || this._resolveSideForAddress(from) || 'home';
      const solverAddr = side === 'away' ? this.peers?.solverAway : this.peers?.solverHome;
      if (solverAddr) {
        this.notify(this.address, solverAddr, 'suggest_target', {
          col: data.col,
          row: data.row
        });
      }
    }
  }

  _resolveSideForAddress(addr) {
    if (!addr) return null;
    if (addr === this.peers?.solverHome || addr.includes('home')) return 'home';
    if (addr === this.peers?.solverAway || addr.includes('away')) return 'away';
    return null;
  }

  _startSimulationLoop() {
    if (this.loopTimer) return;
    const tickMs = config.match?.tickMs || 1600;

    this.loopTimer = setInterval(() => {
      // 1. Advance the Engine
      const broadcastState = this.engine.step();

    // 2. Broadcast state_tick via notify (players get fog-of-war state without predictive tail)
      for (const subscriber of this.hosting.list()) {
        const tickPayload = subscriber.role === 'player'
          ? this.engine.getSolverState()
          : broadcastState;
        this.notify(this.address, subscriber.address, 'state_tick', tickPayload);
      }      

      // 3. Emit dedicated highlight events (e.g. goal / turnover) for commentators & promoters
      if (broadcastState.event) {
        this.hosting.broadcast(broadcastState.event.type, {
          arenaId: broadcastState.arenaId,
          sport: broadcastState.sport,
          tick: broadcastState.tick,
          score: broadcastState.score,
          event: broadcastState.event
        });
      }

      // 4. Request next move computation from Home & Away QNX Solver SPs
      const solverState = this.engine.getSolverState();
      if (this.peers?.solverHome) {
        this.request(this.address, this.peers.solverHome, 'solve', solverState);
      }
      if (this.peers?.solverAway) {
        this.request(this.address, this.peers.solverAway, 'solve', solverState);
      }
    }, tickMs);
  }
};