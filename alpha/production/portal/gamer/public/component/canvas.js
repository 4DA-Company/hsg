import { Component } from './base.js';

export class Canvas extends Component {
  initialize() {
    this.mountedIds = [];
    this.cameraBindings = new Map(); // cameraId -> arenaId
    this.latestArenas = null;
  }

  update({ id, data }) {
    if (!data) return;

    if (id === 'camera_mount') {
      this.mountCameras(data.feeds || []);
      if (this.latestArenas) this.applyStateTick(this.latestArenas);
    } else if (id === 'state_tick') {
      this.latestArenas = data.arenas || {};
      this.applyStateTick(this.latestArenas);
    }
  }

  mountCameras(feeds) {
    this.mountedIds = feeds.map((f) => f.cameraId);
    this.cameraBindings.clear();

    const slotsHtml = feeds
      .map((feed) => {
        this.cameraBindings.set(feed.cameraId, feed.arenaId);
        return `
          <div part="camera-slot" data-camera-id="${feed.cameraId}">
            <div part="svg-mount">${feed.svg}</div>
          </div>
        `;
      })
      .join('');

    this.shadowRoot.innerHTML = `
      <div part="screen" data-count="${feeds.length}">
        ${slotsHtml}
      </div>
    `;

    this.listen();
  }

  applyStateTick(arenas) {
    this.listall('svg[data-camera-id]').forEach((svg) => {
      const camId = svg.getAttribute('data-camera-id');
      const arenaId = this.cameraBindings.get(camId);
      const state = arenas[arenaId];
      if (!state) return;

      // Helper: look up the exact screen center of zone (col, row) from the mounted SVG
      const zoneCenter = (col, row) => {
        const cell = svg.querySelector(`[data-zone="${col},${row}"]`);
        if (!cell) return { x: 400, y: 260 };
        const cx = Number(cell.getAttribute('data-cx'));
        const cy = Number(cell.getAttribute('data-cy'));
        return { x: cx, y: cy };
      };

      // 1. Update Score & Tick HUD text in-place
      const hudScore = svg.getElementById('hud-score');
      if (hudScore) {
        hudScore.textContent = `HOME ${state.score.home} : ${state.score.away} AWAY • T${state.tick}`;
      }

      // 2. Update Sequence Tail (Spectator feed only; omitted in minimal Player feed)
      const tailLayer = svg.getElementById('layer-tail');
      if (tailLayer) {
        if (Array.isArray(state.tail) && state.tail.length > 0) {
          const pts = [zoneCenter(state.ball.col, state.ball.row), ...state.tail.map((z) => zoneCenter(z.col, z.row))]
            .map((p) => `${p.x},${p.y}`)
            .join(' ');
          tailLayer.innerHTML = `<polyline points="${pts}" fill="none" stroke="#7ef9f0" stroke-width="4" stroke-dasharray="8 6" stroke-linecap="round" opacity="0.85" />`;
        } else {
          tailLayer.innerHTML = '';
        }
      }

      // 3. Place Players onto the mounted SVG
      const playersLayer = svg.getElementById('layer-players');
      if (playersLayer) {
        const renderSide = (list = [], label, color) =>
          list.map((p, idx) => {
            const pt = zoneCenter(p.col, p.row);
            const dx = idx % 2 === 0 ? -13 : 13;
            return `
              <g transform="translate(${pt.x + dx}, ${pt.y - 8})">
                <circle r="13" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="2.5" />
                <text y="4" text-anchor="middle" fill="${color}" font-family="monospace" font-size="11" font-weight="bold">${label}</text>
              </g>
            `;
          }).join('');

        playersLayer.innerHTML =
          renderSide(state.home, 'H', '#38bdf8') +
          renderSide(state.away, 'A', '#f59e0b');
      }

      // 4. Place Ball / Puck onto the mounted SVG
      const ballLayer = svg.getElementById('layer-ball');
      if (ballLayer && state.ball) {
        const bPt = zoneCenter(state.ball.col, state.ball.row);
        const ballColor = svg.getAttribute('data-ball-color') || '#00ff66';
        ballLayer.innerHTML = `
          <g transform="translate(${bPt.x}, ${bPt.y + 12})">
            <circle r="9" fill="${ballColor}" stroke="#080c14" stroke-width="2" />
          </g>
        `;
      }
    });
  }

  listen() {
    this.listall('svg [data-zone]').forEach((el) => {
      el.style.cursor = 'pointer';
      el.onclick = () => {
        const [col, row] = el.getAttribute('data-zone').split(',').map(Number);
        this.on({ target: 'b', action: 'suggest_target', payload: { col, row } });
      };
    });
  }
}