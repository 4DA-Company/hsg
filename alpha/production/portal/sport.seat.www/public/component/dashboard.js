import { Component } from './base.js';

export class Dashboard extends Component {
  initialize() {
    this.experience = 'flat'; // 'flat' | 'crt-bw'
    document.state = document.state || {};
    document.state.feeds = document.state.feeds || [];
    document.state.cameras = document.state.cameras || [];
    document.state.arenas = document.state.arenas || {};
    document.state.bannerSvg = document.state.bannerSvg || '';
    document.state.ticker = document.state.ticker || {
      text: 'SEAT ONLINE • TUNING BROADCAST FEEDS',
      tone: '#7ef9f0'
    };
  }

  update(payload) {
    if (!payload) return;

    // 1. Initial camera mount or camera switch (mounts static/base SVG once)
    if (payload.id === 'camera_mount') {
      const data = payload.data || {};
      document.state.feeds = data.feeds || (data.feed ? [data.feed] : document.state.feeds);
      document.state.cameras = data.cameras || document.state.cameras;
      document.state.bannerSvg = data.bannerSvg || document.state.bannerSvg;

      if (data.arenas) {
        document.state.arenas = { ...document.state.arenas, ...data.arenas };
      } else if (data.state && data.feed?.arenaId) {
        document.state.arenas[data.feed.arenaId] = data.state;
      }

      this.render();
      this._mountFeeds();
      this._routeAllArenas();
      return;
    }

    // 2. Live channel list update when Broadcasters/Arenas register or switch
    if (payload.id === 'channels_updated' || payload.id === 'registry_updated') {
      const data = payload.data || {};
      if (Array.isArray(data.cameras)) {
        document.state.cameras = data.cameras;
        this.render();
        this._mountFeeds();
        this._routeAllArenas();
      }
      return;
    }

    // 3. Full SVG frame pushed by a Broadcaster SP via notify('svg_frame')
    if (payload.id === 'svg_frame') {
      const frame = payload.data || {};
      const idx = (document.state.feeds || []).findIndex(
        (f) => f.cameraId === frame.cameraId || f.arenaAddr === frame.arenaAddr
      );
      const targetIdx = idx >= 0 ? idx : 0;

      if (document.state.feeds[targetIdx] && frame.svg) {
        document.state.feeds[targetIdx].svg = frame.svg;
        const canvas = this.get(`canvas-${targetIdx}`);
        if (canvas) {
          canvas.update({ id: 'mount', data: frame.svg });
        }
      }
      return;
    }

    // 4. Arena / Broadcaster state_tick updates document.state and mutates SVG in place
    if (payload.id === 'state_tick') {
      const tickData = payload.data || {};

      if (tickData.bannerSvg) {
        document.state.bannerSvg = tickData.bannerSvg;
        const bannerEl = this.get('banner-mount');
        if (bannerEl) bannerEl.innerHTML = tickData.bannerSvg;
      }

      if (tickData.arenas) {
        document.state.arenas = { ...document.state.arenas, ...tickData.arenas };
      } else if (tickData.arenaId && tickData.ball) {
        document.state.arenas[tickData.arenaId] = tickData;
      }

      // Update lower-third show ticker from latest arena event (goal, turnover, kickoff)
      const activeFeed = document.state.feeds[0];
      const activeArena = activeFeed ? document.state.arenas[activeFeed.arenaId] : null;
      if (activeArena?.event?.text) {
        document.state.ticker = {
          text: activeArena.event.text,
          tone: activeArena.event.tone || '#00ff66'
        };
        const tickerEl = this.get('seat-ticker');
        if (tickerEl) {
          tickerEl.textContent = document.state.ticker.text;
          tickerEl.style.color = document.state.ticker.tone;
        }
      }

      this._routeAllArenas();
    }
  }

  _mountFeeds() {
    const feeds = document.state.feeds || [];
    feeds.forEach((feed, idx) => {
      const canvas = this.get(`canvas-${idx}`);
      if (canvas && feed?.svg) {
        canvas.update({ id: 'mount', data: feed.svg });
      }
    });
  }

  _routeAllArenas() {
    const arenas = document.state.arenas || {};
    const feeds = document.state.feeds || [];
    feeds.forEach((feed, idx) => {
      const canvas = this.get(`canvas-${idx}`);
      const arenaState = arenas[feed.arenaId] || arenas[feed.arenaAddr];
      if (canvas && arenaState) {
        canvas.update({ id: 'tick', data: arenaState });
      }
    });
  }

  render() {
    const feeds = document.state.feeds || [];
    const cameras = document.state.cameras || [];
    const isCrt = this.experience === 'crt-bw';
    const bannerSvg = document.state.bannerSvg || '';
    const ticker = document.state.ticker || { text: 'LIVE BROADCAST', tone: '#7ef9f0' };

    const cameraListHtml = cameras
      .map((cam) => `
        <button
          type="button"
          part="cam-item ${cam.active ? 'cam-item-active' : ''}"
          data-select-cam="${cam.cameraId}"
          data-arena-addr="${cam.arenaAddr || ''}"
          data-broadcaster-addr="${cam.broadcasterAddr || ''}">
          <span part="cam-channel">${cam.channelName}</span>
          <span part="cam-meta">${cam.callSign} • ${(cam.sport || 'FOOTBALL').toUpperCase()}</span>
        </button>
      `)
      .join('');

    const slotsHtml = (feeds.length > 0 ? feeds : [{ cameraId: 'standby' }])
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
              <button type="button" id="btn-exp-flat" part="rail-btn ${!isCrt ? 'rail-btn-active' : ''}">
                FLAT OLED
              </button>
              <button type="button" id="btn-exp-bw" part="rail-btn ${isCrt ? 'rail-btn-active' : ''}">
                1960s B&amp;W CRT
              </button>
            </div>

            <div part="rail-section rail-cameras">
              <div part="rail-label">CHANNEL CAMERAS</div>
              <div part="cam-list">${cameraListHtml}</div>
            </div>

            <div part="rail-section">
              <div part="rail-label">SHOW FEED</div>
              <div part="cam-item cam-item-active">
                <span part="cam-channel">SEAT VIEW</span>
                <span id="seat-ticker" part="cam-meta" style="color: ${ticker.tone};">${ticker.text}</span>
              </div>
            </div>

            <div part="rail-footer">
              <button type="button" id="btn-exit" part="btn-exit">EXIT SEAT</button>
            </div>
          </aside>

          <main part="bezel ${isCrt ? 'bezel-crt' : ''}">
            <div part="screen ${isCrt ? 'canvas-crt' : ''}" data-count="${Math.max(1, feeds.length)}">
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
      this._routeAllArenas();
    };

    const flatBtn = this.get('btn-exp-flat');
    if (flatBtn) flatBtn.onclick = () => remountWithSkin('flat');

    const bwBtn = this.get('btn-exp-bw');
    if (bwBtn) bwBtn.onclick = () => remountWithSkin('crt-bw');

    this.listall('button[data-select-cam]').forEach((btn) => {
      btn.onclick = () => {
        const cameraId = btn.getAttribute('data-select-cam');
        const arenaAddr = btn.getAttribute('data-arena-addr');
        const broadcasterAddr = btn.getAttribute('data-broadcaster-addr');

        // Optimistically highlight the selected camera in the rail
        document.state.cameras = (document.state.cameras || []).map((cam) => ({
          ...cam,
          active: cam.cameraId === cameraId
        }));
        this.render();
        this._mountFeeds();
        this._routeAllArenas();

        this.on({
          action: 'select_camera',
          payload: { cameraId, arenaAddr, broadcasterAddr }
        });
      };
    });

    const exitBtn = this.get('btn-exit');
    if (exitBtn) {
      exitBtn.onclick = () => this.on({ action: 'exit', payload: {} });
    }
  }
}