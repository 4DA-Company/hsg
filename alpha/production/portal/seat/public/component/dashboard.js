import { Component } from './base.js';

export class Dashboard extends Component {
  initialize() {
    this.experience = 'flat'; // 'flat' | 'crt-bw'
    this.camState = { feeds: [], canAddMore: true };
  }

  update(payload) {
    if (payload?.data) {
      this.camState = payload.data;
    }

    // Re-render dashboard chrome if camera count changed, then forward stream to canvas
    this.render();
    ['canvas'].forEach((id) => {
      this.get(id)?.update(payload);
    });
  }

  render() {
    const feeds = this.camState.feeds || [];
    const canAdd = Boolean(this.camState.canAddMore);
    const canRemove = feeds.length > 1;
    const lastCamId = feeds.length ? feeds[feeds.length - 1].cameraId : '';

    this.shadowRoot.innerHTML = `
      <div part="chassis" data-experience="${this.experience}">
        <header part="controls">
          <div part="controls-group">
            <span part="tally-dot"></span>
            <span part="brand">HSG GRAND VIEW • ${feeds.length} CAM</span>
          </div>

          <div part="controls-group">
            <button id="btn-exp-flat" part="btn-control ${this.experience === 'flat' ? 'btn-active' : ''}">
              FLAT OLED
            </button>
            <button id="btn-exp-bw" part="btn-control ${this.experience === 'crt-bw' ? 'btn-active' : ''}">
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

        <div part="bezel">
          <hsg-canvas id="canvas" part="canvas" exportparts="screen, camera-slot, svg-mount"></hsg-canvas>
          <div part="screen-overlay"></div>
        </div>
      </div>
    `;

    this.listen();
  }

  listen() {
    const flatBtn = this.get('btn-exp-flat');
    if (flatBtn) {
      flatBtn.onclick = () => {
        this.experience = 'flat';
        this.render();
        this.get('canvas')?.update({ id: 'camera_sync', data: this.camState });
      };
    }

    const bwBtn = this.get('btn-exp-bw');
    if (bwBtn) {
      bwBtn.onclick = () => {
        this.experience = 'crt-bw';
        this.render();
        this.get('canvas')?.update({ id: 'camera_sync', data: this.camState });
      };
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
  }
}