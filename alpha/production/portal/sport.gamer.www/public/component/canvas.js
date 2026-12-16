import { Component } from './base.js';

export class Canvas extends Component {
  initialize() {
    this.svgString = '';
  }

  update({ id, data }) {
    if (id === 'mount') {
      this.svgString = data || '';
      this.render();
      return;
    }

    if (id === 'tick' && data) {
      this.applyState(data);
    }
  }

  render() {
    this.shadowRoot.innerHTML = `<div part="svg-mount">${this.svgString}</div>`;
    this.listen();
  }

  applyState(state) {
    const svg = this.shadowRoot.querySelector('svg');
    if (!svg) return;

    const zoneCenter = (col, row) => {
      const cell = svg.querySelector(`[data-zone="${col},${row}"]`);
      if (!cell) return { x: 400, y: 260 };
      return {
        x: Number(cell.getAttribute('data-cx')),
        y: Number(cell.getAttribute('data-cy'))
      };
    };

    const hudScore = svg.getElementById('hud-score');
    if (hudScore) {
      hudScore.textContent = `HOME ${state.score.home} : ${state.score.away} AWAY • T${state.tick}`;
    }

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

    const targetLayer = svg.getElementById('layer-target');
    if (targetLayer) {
      if (state.targetZone) {
        const tPt = zoneCenter(state.targetZone.col, state.targetZone.row);
        targetLayer.innerHTML = `
          <g transform="translate(${tPt.x}, ${tPt.y})">
            <circle r="26" fill="none" stroke="#00ff66" stroke-width="2" stroke-dasharray="5 4" />
            <circle r="4" fill="#00ff66" />
          </g>
        `;
      } else {
        targetLayer.innerHTML = '';
      }
    }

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