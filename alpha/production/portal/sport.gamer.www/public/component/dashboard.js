import { Component } from './base.js';

export class Dashboard extends Component {
  initialize() {
    this.experience = 'flat'; // 'flat' | 'crt-bw'
    document.state = document.state || {};
    document.state.feed = document.state.feed || null;
    document.state.playerMeta = document.state.playerMeta || null;
    document.state.arena = document.state.arena || null;
    document.state.targetZone = document.state.targetZone || null;
    document.state.bannerSvg = document.state.bannerSvg || '';
  }

  update(payload) {
    if (!payload) return;

    // 1. Official broadcaster camera mounts the static SVG ONCE
    if (payload.id === 'camera_mount') {
      const data = payload.data || {};
      const feed = data.feed || (Array.isArray(data.feeds) ? data.feeds[0] : null);

      document.state.feed = feed;
      document.state.playerMeta = data.playerMeta || document.state.playerMeta;
      document.state.bannerSvg = data.bannerSvg || document.state.bannerSvg;

      if (data.state) {
        document.state.arena = data.state;
      }

      this.render();
      this._mountOfficialFeed();
      if (document.state.arena) {
        this._applyArenaState(document.state.arena);
      }
      return;
    }

    // 2. Arena state_tick updates document.state and mutates the mounted SVG in place
    if (payload.id === 'state_tick') {
      const tickData = payload.data || {};

      if (tickData.bannerSvg) {
        document.state.bannerSvg = tickData.bannerSvg;
        const bannerEl = this.get('banner-mount');
        if (bannerEl) bannerEl.innerHTML = tickData.bannerSvg;
      }

      if (tickData.targetZone !== undefined) {
        document.state.targetZone = tickData.targetZone;
      }

      const targetEl = this.get('target-readout');
      if (targetEl && (tickData.targetLabel || document.state.targetZone)) {
        const tz = document.state.targetZone;
        targetEl.textContent = tickData.targetLabel || `(${tz.col}, ${tz.row})`;
      }

      const arenaId = document.state.feed?.arenaId;
      const arenaState = tickData.arenas
        ? (arenaId ? tickData.arenas[arenaId] : Object.values(tickData.arenas)[0])
        : tickData;

      if (arenaState && arenaState.ball) {
        document.state.arena = arenaState;
        this._applyArenaState(arenaState);
      }
    }

    if (payload.id === 'target_locked') {
      const tz = payload.data?.target;
      if (tz) {
        document.state.targetZone = tz;
        const targetEl = this.get('target-readout');
        if (targetEl) targetEl.textContent = `LOCKED (${tz.col}, ${tz.row})`;
        if (document.state.arena) this._applyArenaState(document.state.arena);
      }
      return;
    }
  }

  _mountOfficialFeed() {
    const feed = document.state.feed;
    const canvas = this.get('canvas-0');
    if (canvas && feed?.svg) {
      canvas.update({ id: 'mount', data: feed.svg });
    }
  }

  _applyArenaState(arenaState) {
    const canvas = this.get('canvas-0');
    if (canvas && arenaState) {
      canvas.update({
        id: 'tick',
        data: {
          ...arenaState,
          targetZone: document.state.targetZone || arenaState.targetZone || null
        }
      });
    }
  }

  render() {
    const feed = document.state.feed;
    const meta = document.state.playerMeta || { side: 'HOME', sport: 'FOOTBALL' };
    const isCrt = this.experience === 'crt-bw';
    const bannerSvg = document.state.bannerSvg || '';
    const tz = document.state.targetZone;
    const targetLabel = tz ? `(${tz.col}, ${tz.row})` : 'CLICK ANY ZONE';

    this.shadowRoot.innerHTML = `
      <div part="shell">
        <header part="topbar">
          <div part="logo-box">
            <img src="logo.svg" alt="HSG" part="logo-img" />
          </div>
          <div id="banner-mount" part="banner-box">${bannerSvg}</div>
        </header>

        <div part="body-area">
          <aside part="left-rail">
            <div part="rail-section">
              <div part="rail-label">DISPLAY TUBE</div>
              <button type="button" id="btn-exp-flat" part="rail-btn ${!isCrt ? 'rail-btn-active' : ''}">
                FLAT OLED
              </button>
              <button type="button" id="btn-exp-bw" part="rail-btn ${isCrt ? 'rail-btn-active' : ''}">
                1960s B&amp;W CRT
              </button>
            </div>

            <div part="rail-section rail-cameras">
              <div part="rail-label">OFFICIAL FEED</div>
              <div part="cam-item cam-item-active">
                <span part="cam-channel">${feed?.channelName || 'OFFICIAL CAM'}</span>
                <span part="cam-meta">${feed?.callSign || 'LOCKED'} • ${(meta.sport || 'FOOTBALL').toUpperCase()}</span>
              </div>
            </div>

            <div part="rail-section rail-cameras">
              <div part="rail-label">PLAYMAKER TELEMETRY</div>
              <div part="cam-item cam-item-active">
                <span part="cam-channel">SIDE: ${(meta.side || 'HOME').toUpperCase()}</span>
                <span part="cam-meta">TEAM LEADER • DIRECT LINK</span>
              </div>
              <div part="cam-item">
                <span part="cam-channel">TARGET VECTOR</span>
                <span id="target-readout" part="cam-meta">${targetLabel}</span>
              </div>
            </div>

            <div part="rail-footer">
              <button type="button" id="btn-exit" part="btn-exit">EXIT ARENA</button>
            </div>
          </aside>

          <main part="bezel ${isCrt ? 'bezel-crt' : ''}">
            <div part="screen ${isCrt ? 'canvas-crt' : ''}" data-count="1">
              <div part="camera-slot" data-camera-id="${feed?.cameraId || 'official'}">
                <hsg-canvas id="canvas-0" part="canvas" exportparts="svg-mount"></hsg-canvas>
              </div>
            </div>
            <div part="screen-overlay ${isCrt ? 'overlay-crt' : ''}"></div>
          </main>
        </div>
      </div>
    `;

    this.listen();
  }

  listen() {
    const remountWithSkin = (nextExperience) => {
      this.experience = nextExperience;
      this.render();
      this._mountOfficialFeed();
      if (document.state.arena) {
        this._applyArenaState(document.state.arena);
      }
    };

    const flatBtn = this.get('btn-exp-flat');
    if (flatBtn) flatBtn.onclick = () => remountWithSkin('flat');

    const bwBtn = this.get('btn-exp-bw');
    if (bwBtn) bwBtn.onclick = () => remountWithSkin('crt-bw');

    const exitBtn = this.get('btn-exit');
    if (exitBtn) {
      exitBtn.onclick = () => this.on({ action: 'exit', payload: {} });
    }

    const canvas = this.get('canvas-0');
    if (canvas) {
      canvas.on = (msg) => {
        if (msg?.target === 'b' && msg.action === 'suggest_target') {
          document.state.targetZone = { col: msg.payload.col, row: msg.payload.row };
          const targetEl = this.get('target-readout');
          if (targetEl) {
            targetEl.textContent = `(${msg.payload.col}, ${msg.payload.row})`;
          }
          if (document.state.arena) {
            this._applyArenaState(document.state.arena);
          }
          this.on({ action: 'suggest_target', payload: msg.payload });
        }
      };
    }
  }
}