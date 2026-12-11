import { Dashboard } from './component/dashboard.js';
import { Canvas } from './component/canvas.js';
import {Lobby } from './component/lobby.js'

customElements.define('main-dashboard', Dashboard);
customElements.define('main-lobby', Lobby);
customElements.define('hsv-canvas', Canvas);

import { Proxy } from './backfront.js';
new class extends Proxy {
  /** custome message handling */
};