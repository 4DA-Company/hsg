import { Component } from './base.js';

export class Dashboard extends Component {
  initialize() {
    this.experience = 'flat'; // 'flat' | 'crt-bw'
    this.camState = { feeds: [], cameras: [], playerMeta: null, bannerSvg: '' };
    this.latestTick = null;
  }

  update(payload) {
    if (payload?.id === 'camera_mount') {
      this.camState = payload.data;
      this.render();
      this._mountFeeds();
      if (this.latestTick) this._routeTick(this.latestTick.data);
      return;
    }

    if (payload?.id === 'state_tick') {
      this.latestTick = payload;
      if (payload.data?.bannerSvg) {
        const bannerEl = this.get('banner-mount');
        if (bannerEl) bannerEl.innerHTML = payload.data.bannerSvg;
      }
      if (payload.data?.targetLabel) {
        const targetEl = this.get('target-readout');
        if (targetEl) targetEl.textContent = payload.data.targetLabel;
      }
      this._routeTick(payload.data);
    }
  }

  _mountFeeds() {
    const feeds = this.camState.feeds || [];
    feeds.forEach((feed, idx) => {
      const canvas = this.get(`canvas-${idx}`);
      if (canvas) {
        canvas.update({ id: 'mount', data: feed.svg });
      }
    });
  }

  _routeTick(tickData) {
    const arenas = tickData?.arenas || {};
    const feeds = this.camState.feeds || [];
    feeds.forEach((feed, idx) => {
      const canvas = this.get(`canvas-${idx}`);
      const arenaState = arenas[feed.arenaId];
      if (canvas && arenaState) {
        canvas.update({ id: 'tick', data: arenaState });
      }
    });
  }

  render() {
    const feeds = this.camState.feeds || [];
    const cameras = this.camState.cameras || [];
    const meta = this.camState.playerMeta;
    const isCrt = this.experience === 'crt-bw';
    const bannerSvg = this.latestTick?.data?.bannerSvg || this.camState.bannerSvg || '';
    const targetLabel = this.latestTick?.data?.targetLabel || 'CLICK ANY ZONE';

    const cameraListHtml = cameras
      .map((cam) => `
        <button
          part="cam-item ${cam.active ? 'cam-item-active' : ''}"
          data-select-cam="${cam.cameraId}">
          <span part="cam-channel">${cam.channelName}</span>
          <span part="cam-meta">${cam.callSign} • ${cam.sport.toUpperCase()}</span>
        </button>
      `)
      .join('');

    const slotsHtml = feeds
      .map((feed, idx) => `
        <div part="camera-slot" data-camera-id="${feed.cameraId}">
          <hsg-canvas id="canvas-${idx}" part="canvas" exportparts="svg-mount"></hsg-canvas>
        </div>
      `)
      .join('');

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
              <button id="btn-exp-flat" part="rail-btn ${!isCrt ? 'rail-btn-active' : ''}">
                FLAT OLED
              </button>
              <button id="btn-exp-bw" part="rail-btn ${isCrt ? 'rail-btn-active' : ''}">
                1960s B&amp;W CRT
              </button>
            </div>

            ${cameras.length > 0 ? `
              <div part="rail-section rail-cameras">
                <div part="rail-label">CHANNEL CAMERAS</div>
                <div part="cam-list">${cameraListHtml}</div>
              </div>
            ` : ''}

            ${meta ? `
              <div part="rail-section rail-cameras">
                <div part="rail-label">PLAYMAKER TELEMETRY</div>
                <div part="cam-item cam-item-active">
                  <span part="cam-channel">SIDE: ${meta.side}</span>
                  <span part="cam-meta">${meta.sport} • ACTIVE ENGINE</span>
                </div>
                <div part="cam-item">
                  <span part="cam-channel">TARGET VECTOR</span>
                  <span id="target-readout" part="cam-meta">${targetLabel}</span>
                </div>
              </div>
            ` : ''}

            <div part="rail-footer">
              <button id="btn-exit" part="btn-exit">EXIT ARENA</button>
            </div>
          </aside>

          <main part="bezel ${isCrt ? 'bezel-crt' : ''}">
            <div part="screen ${isCrt ? 'canvas-crt' : ''}" data-count="${feeds.length}">
              ${slotsHtml}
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
      this._mountFeeds();
      if (this.latestTick) this._routeTick(this.latestTick.data);
    };

    const flatBtn = this.get('btn-exp-flat');
    if (flatBtn) flatBtn.onclick = () => remountWithSkin('flat');

    const bwBtn = this.get('btn-exp-bw');
    if (bwBtn) bwBtn.onclick = () => remountWithSkin('crt-bw');

    this.listall('button[data-select-cam]').forEach((btn) => {
      btn.onclick = () => {
        this.on({
          action: 'select_camera',
          payload: { cameraId: btn.dataset.selectCam }
        });
      };
    });

    const exitBtn = this.get('btn-exit');
    if (exitBtn) {
      exitBtn.onclick = () => this.on({ action: 'exit', payload: {} });
    }

    (this.camState.feeds || []).forEach((_, idx) => {
      const canvas = this.get(`canvas-${idx}`);
      if (!canvas) return;
      canvas.on = (msg) => {
        if (msg?.target === 'b') {
          this.on({ action: msg.action, payload: msg.payload });
        }
      };
    });
  }
}