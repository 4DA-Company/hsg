// core/framework/media.js
'use strict';

const crypto = require('crypto');

/**
 * Abstract Broadcaster (Camera / Media Renderer SP).
 * Renders an Arena's 4x3 state into a self-contained SVG scene and can
 * syndicate its feed across multiple Channels simultaneously.
 */
class Broadcaster {
  constructor(config = {}) {
    if (new.target === Broadcaster) {
      throw new TypeError('Broadcaster is an abstract class and cannot be instantiated directly.');
    }
    this.broadcasterId = config.broadcasterId || `bcast_${crypto.randomBytes(3).toString('hex')}`;
    this.callSign = config.callSign || 'CAM-01';
    this.angle = config.angle || 'TOP_DOWN';
    this.channels = new Set(); // Many-to-many: Channel IDs carrying this broadcaster
  }

  /**
   * Renders a self-contained SVG string adhering to <hsg-canvas> standard tags.
   * @param {Object} arenaDelta
   * @param {string} channelName - Silly channel watermark
   * @returns {string}
   */
  renderSvg(arenaDelta, channelName) {
    throw new Error('Subclass must implement: renderSvg(arenaDelta, channelName)');
  }

  joinChannel(channelId) {
    this.channels.add(channelId);
  }

  leaveChannel(channelId) {
    this.channels.delete(channelId);
  }

  toJSON() {
    return {
      broadcasterId: this.broadcasterId,
      callSign: this.callSign,
      angle: this.angle,
      channels: Array.from(this.channels)
    };
  }
}

/**
 * Concrete Multi-Sport SVG Broadcaster.
 * Automatically renders Football pitch, Basketball hardwood, or Hockey ice rink SVG
 * based on the incoming Arena delta's sport.
 */
class MultiSportSvgBroadcaster extends Broadcaster {
  renderSvg(delta, channelName = 'HSG TV') {
    const W = 800;
    const H = 520;
    const padX = 60;
    const padY = 54;
    const cellW = (W - padX * 2) / 4;
    const cellH = (H - padY * 2) / 3;
    const sport = delta.sport || 'football';

    // Sport-specific surface palette
    const theme = {
      football:   { bg: '#07140e', cell: 'rgba(16, 185, 129, 0.08)', stroke: '#134e3a', goal: '#f59e0b', ball: '#00ff66' },
      basketball: { bg: '#18100a', cell: 'rgba(217, 119, 6, 0.10)',  stroke: '#78350f', goal: '#38bdf8', ball: '#fb923c' },
      hockey:     { bg: '#09131c', cell: 'rgba(186, 230, 253, 0.09)', stroke: '#1e3a5f', goal: '#fb7185', ball: '#e2e8f0' }
    }[sport] || { bg: '#080c14', cell: 'rgba(15,23,42,0.75)', stroke: '#1e293b', goal: '#f59e0b', ball: '#00ff66' };

    const project = (col, row) => {
      if (this.angle === 'ISOMETRIC') {
        const cx = padX + (col + 0.5) * cellW;
        const cy = padY + (row + 0.5) * cellH;
        return {
          x: (cx - W / 2) * 0.88 + (cy - H / 2) * 0.28 + W / 2,
          y: (cy - H / 2) * 0.68 + H / 2 + 22
        };
      }
      if (this.angle === 'MIRROR_AWAY') {
        return {
          x: padX + (3 - col + 0.5) * cellW,
          y: padY + (2 - row + 0.5) * cellH
        };
      }
      return {
        x: padX + (col + 0.5) * cellW,
        y: padY + (row + 0.5) * cellH
      };
    };

    let zonesSvg = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const isGoal = (c === 0 || c === 3) && r === 1;
        const x = padX + c * cellW;
        const y = padY + r * cellH;
        zonesSvg += `
          <rect data-zone="${c},${r}" x="${x}" y="${y}" width="${cellW}" height="${cellH}"
            fill="${isGoal ? 'rgba(245,158,11,0.16)' : theme.cell}"
            stroke="${isGoal ? theme.goal : theme.stroke}" stroke-width="2" />
          <text x="${x + 10}" y="${y + 20}" fill="#64748b" font-family="monospace" font-size="11">(${c},${r})</text>
        `;
      }
    }

    const ballPt = project(delta.ball.col, delta.ball.row);
    const tailPts = [ballPt, ...(delta.sequenceTail || []).map((z) => project(z.col, z.row))]
      .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(' ');

    const renderPlayers = (list, side, color) =>
      list.map((p, idx) => {
        const pt = project(p.col, p.row);
        const offset = idx % 2 === 0 ? -12 : 12;
        return `
          <g data-side="${side}" data-zone="${p.col},${p.row}" transform="translate(${(pt.x + offset).toFixed(1)}, ${(pt.y - 8).toFixed(1)})">
            <circle r="13" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="2.5" />
            <text y="4" text-anchor="middle" fill="${color}" font-family="monospace" font-size="11" font-weight="bold">
              ${side === 'home' ? 'H' : 'A'}
            </text>
          </g>
        `;
      }).join('');

    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" data-broadcaster-id="${this.broadcasterId}">
        <rect width="${W}" height="${H}" rx="12" fill="${theme.bg}" />
        ${zonesSvg}
        <polyline id="sequence-tail" points="${tailPts}" fill="none" stroke="#7ef9f0"
          stroke-width="4" stroke-dasharray="8 6" stroke-linecap="round" opacity="0.85" />
        ${renderPlayers(delta.formations.home, 'home', '#38bdf8')}
        ${renderPlayers(delta.formations.away, 'away', '#f59e0b')}
        <g id="ball" data-zone="${delta.ball.col},${delta.ball.row}" transform="translate(${ballPt.x.toFixed(1)}, ${(ballPt.y + 12).toFixed(1)})">
          <circle r="9" fill="${theme.ball}" stroke="#080c14" stroke-width="2" />
        </g>
        <g id="camera-hud">
          <rect x="16" y="12" width="420" height="28" rx="6" fill="#070b14" stroke="#1e293b" />
          <circle cx="30" cy="26" r="5" fill="#00ff66" />
          <text x="44" y="30" fill="#7ef9f0" font-family="monospace" font-size="11" font-weight="bold">
            ${channelName.toUpperCase()} • ${this.callSign} (${sport.toUpperCase()})
          </text>
          <text x="${W - 20}" y="30" text-anchor="end" fill="#e2e8f0" font-family="monospace" font-size="14" font-weight="bold">
            HOME ${delta.score.home} : ${delta.score.away} AWAY • T${delta.tick}
          </text>
        </g>
      </svg>
    `;
  }
}

/**
 * Channel SP: Curates multiple Broadcaster SPs under a silly network brand.
 * Spectators simply add/remove camera feeds exposed across Channels.
 */
class Channel {
  constructor(config = {}) {
    this.channelId = config.channelId || `chan_${crypto.randomBytes(3).toString('hex')}`;
    this.sillyName = config.sillyName || 'Flying Turnip Sports';
    this.broadcasters = new Map(); // broadcasterId -> { broadcaster, arenaId }
  }

  addBroadcaster(broadcaster, arenaId) {
    this.broadcasters.set(broadcaster.broadcasterId, { broadcaster, arenaId });
    broadcaster.joinChannel(this.channelId);
    return { ok: true, channelId: this.channelId, broadcasterId: broadcaster.broadcasterId };
  }

  removeBroadcaster(broadcasterId) {
    const entry = this.broadcasters.get(broadcasterId);
    if (entry) {
      entry.broadcaster.leaveChannel(this.channelId);
      this.broadcasters.delete(broadcasterId);
    }
    return { ok: true, channelId: this.channelId, broadcasterId };
  }

  /**
   * Produces all SVG camera streams currently carried by this Channel.
   * @param {Map<string, Object>} arenaDeltasById - Latest delta per Arena SP
   */
  renderChannelFeeds(arenaDeltasById) {
    const feeds = [];
    for (const [bId, { broadcaster, arenaId }] of this.broadcasters.entries()) {
      const delta = arenaDeltasById.get(arenaId);
      if (!delta) continue;
      feeds.push({
        cameraId: `${this.channelId}::${bId}`,
        channelId: this.channelId,
        channelName: this.sillyName,
        broadcasterId: bId,
        sport: delta.sport,
        svg: broadcaster.renderSvg(delta, this.sillyName)
      });
    }
    return feeds;
  }

  toJSON() {
    return {
      channelId: this.channelId,
      sillyName: this.sillyName,
      broadcasterCount: this.broadcasters.size
    };
  }
}

module.exports = { Broadcaster, MultiSportSvgBroadcaster, Channel };