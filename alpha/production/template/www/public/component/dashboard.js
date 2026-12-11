import { Component } from './base.js';

export class Dashboard extends Component {
  initialize() {
  }

  update(payload) {

    ['canvas'].forEach((id) => {
      this.get(id)?.update(payload);
    }); 
    
    this.render()
  }

  render() {
    this.shadowRoot.innerHTML = `
      <hsg-canvas part="canvas" exportparts="target of css"></hsg-canvas>
    `;
    this.listen();
  }

  listen() {
    ['canvas'].forEach((id) => {
      const el = this.get(id);
      if (!el) return;
      el.on = (msg) => {
        const { target, action, payload } = msg;
        switch (target) {
          case 'b':
            this.on({ action, payload });
            break;
          case 'f':
            break;
          default:
        }
      };
    });
  }
}