import { Component } from './base.js';

export class Canvas extends Component {
  initialize() {
    this.state = { feeds: [] };
  }

  update({ id, data }) {
    if (data) {
      this.state = data;
      this.render();
    }
  }

  render() {
    const { feeds = [] } = this.state;

    const slotsHtml = feeds
      .map((feed) => `
        <div part="camera-slot" data-camera-id="${feed.cameraId}">
          <div part="svg-mount">${feed.svg}</div>
        </div>
      `)
      .join('');

    this.shadowRoot.innerHTML = `
      <div part="screen" data-count="${feeds.length}">
        ${slotsHtml}
      </div>
    `;

    this.listen();
  }

  listen() {
    // Bind standard SVG tags emitted by the Camera SP ([data-zone], #ball, #sequence-tail)
    this.listall('svg [data-zone]').forEach((el) => {
      el.onmouseenter = () => el.setAttribute('data-hover', 'true');
      el.onmouseleave = () => el.removeAttribute('data-hover');
    });
  }
}