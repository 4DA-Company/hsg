import { Component } from './base.js';

export class Canvas extends Component {
  initialize() {
  }

  update({ id, data }) {
    this.state = data;
    this.render();
  }

  render() {
    this.shadowRoot.innerHTML = `
    <div>HSG Arena</div>
    `;
    this.listen();
  }

  listen() {
    this.click = this.on({ target: 'f', action: 'a', data: 'd' })
  }
}