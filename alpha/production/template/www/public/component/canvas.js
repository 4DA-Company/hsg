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
    <h1>HSG Arena</h1>
    `;
    this.listen();
  }

  listen() {
    this.click = this.on({ target: 'f', action: 'a', data: 'd' })
  }
}