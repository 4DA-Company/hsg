import { Component } from './base.js';

export class Dashboard extends Component {
  initialize() {
    this.experience = 'flat'; // 'flat' | 'crt-bw'
    this.camState = { feeds: [], canAddMore: true };
    this.latestTick = null;
  }

  update(payload) {
    if (payload?.id === 'camera_mount') {
      this.camState = payload.data;
      this.render();
      this.get('canvas')?.update(payload);
      if (this.latestTick) {
        this.get('canvas')?.update(this.latestTick);
      }
      return;
    }

    if (payload?.id === 'state_tick') {
      this.latestTick = payload;
      this.get('canvas')?.update(payload);
    }
  }

  render() {
    const feeds = this.camState.feeds || [];
    const canAdd = Boolean(this.camState.canAddMore);
    const canRemove = feeds.length > 1;
    const lastCamId = feeds.length ? feeds[feeds.length - 1].cameraId : '';
    const isCrt = this.experience === 'crt-bw';

    this.shadowRoot.innerHTML = `
      <div part="chassis">
        <header part="controls">
          <div part="controls-group">
            <span part="tally-dot"></span>
            <span part="brand">HSG GRAND VIEW • ${feeds.length} CAM</span>
          </div>

          <div part="controls-group">
            <button id="btn-exp-flat" part="btn-control ${!isCrt ? 'btn-active' : ''}">
              FLAT OLED
            </button>
            <button id="btn-exp-bw" part="btn-control ${isCrt ? 'btn-active' : ''}">
              1960s B&W TV
            </button>
          </div>

          <div part="controls-group">
            <button id="btn-add-cam" part="btn-control" ${canAdd ? '' : 'disabled'}>
              + ADD CAM
            </button>
            <button id="btn-rem-cam" part="btn-control" data-cam="${lastCamId}" ${canRemove ? '' : 'disabled'}>
              − REMOVE CAM
            </button>
            <button id="btn-exit" part="btn-exit">
              EXIT
            </button>
          </div>
        </header>

        <div part="bezel ${isCrt ? 'bezel-crt' : ''}">
          <hsg-canvas id="canvas" part="canvas ${isCrt ? 'canvas-crt' : ''}" exportparts="screen, camera-slot, svg-mount"></hsg-canvas>
          <div part="screen-overlay ${isCrt ? 'overlay-crt' : ''}"></div>
        </div>
      </div>
    `;

    this.listen();
  }

  listen() {
    const remountWithSkin = (nextExperience) => {
      this.experience = nextExperience;
      this.render();
      const canvas = this.get('canvas');
      if (canvas) {
        canvas.update({ id: 'camera_mount', data: this.camState });
        if (this.latestTick) {
          canvas.update(this.latestTick);
        }
      }
    };

    const flatBtn = this.get('btn-exp-flat');
    if (flatBtn) {
      flatBtn.onclick = () => remountWithSkin('flat');
    }

    const bwBtn = this.get('btn-exp-bw');
    if (bwBtn) {
      bwBtn.onclick = () => remountWithSkin('crt-bw');
    }

    const addBtn = this.get('btn-add-cam');
    if (addBtn) {
      addBtn.onclick = () => this.on({ action: 'add_camera', payload: {} });
    }

    const remBtn = this.get('btn-rem-cam');
    if (remBtn) {
      remBtn.onclick = () => {
        const cameraId = remBtn.dataset.cam;
        if (cameraId) this.on({ action: 'remove_camera', payload: { cameraId } });
      };
    }

    const exitBtn = this.get('btn-exit');
    if (exitBtn) {
      exitBtn.onclick = () => this.on({ action: 'exit', payload: {} });
    }

    const canvas = this.get('canvas');
    if (canvas) {
      canvas.on = (msg) => {
        if (msg?.target === 'b') {
          this.on({ action: msg.action, payload: msg.payload });
        }
      };
    }
  }
}