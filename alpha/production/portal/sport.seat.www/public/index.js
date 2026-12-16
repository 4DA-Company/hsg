import { Dashboard } from './component/dashboard.js';
import { Canvas } from './component/canvas.js';
import {Lobby } from './component/lobby.js'
import { Welcomeback } from './component/welcomeback.js';

customElements.define('main-welcomeback', Welcomeback)
customElements.define('main-lobby', Lobby);
customElements.define('main-dashboard', Dashboard);
customElements.define('hsg-canvas', Canvas);

import { Proxy } from './backfront.js';
new class extends Proxy {
  /** custome message handling */
};