const config = require('./config')

class Console extends require('./system') {
  constructor(config) {
    super(config.access, false)

    this.client = config.client

    this.connect(this.host)
  }

  onGranted(data) {
    console.log('granted', data)
    const { context, ws } = this.client

    portal.send('access', { granted: true, message: { id: 'init', data: {} } }, context, ws)
    this.request(this.address, config.peers.broadcaster, 'subscribe', { mode: 'spectator', arenaAddr: config.peers.football })

    this.request(this.address, config.peers.football, 'subscribe', {
      role: 'spectator',
      name: 'Seat Portal'
    });

  }

  onDenied(data) {
    console.log('denied', data)
    const { context, ws } = this.client
    portal.send('access', { granted: false, message: this.credential }, context, ws)
  }

  onEvent(id, packet) {
    const data = JSON.parse(packet.transformer.data)
    const { context, ws } = this.client;
    portal.send(id, data, context, ws)
  }


  onResponse(id, packet) {
    const data = JSON.parse(packet.transformer.data)
    console.log(id, data)
    switch (id) {
    }
  }


  handleClientRequest(action, payload) {
    console.log(action, payload)
    switch (action) {
      /**the rest of the protocol between console and arena
       * Everything is broascasted from the arena via camera SPs
       * So the data arrives here only via cameras to then be forwarded to the web UI
       * The user subscribe/unsubscribe to cameras to view the match
       * A user can subscribe to more than one camera.
       */
    }
  }

  handleExit(data) {
    this.signoff(this.credential);
  }
}

const portal = new class extends require('./portal').NonSecure {
  constructor() {
    super(config.port, config.home);
    this.start(() => console.log('on', config.port))
  }

  onConnection(context, ws) {
    this.send('init', {}, context, ws)
    this.handleAccess(config.system.access, context, ws)
  }

  onClose(context, ws) {
    context.console?.handleExit()
  }

  onAction(id, data, context, ws) {
    switch (id) {
      case 'access': this.handleAccess(data, context, ws); break;
      case 'exit': this.handleExit(data, context, ws); break;
      default: this.handleRequest(id, data, context, ws); break;
    }
  }

  handleAccess(data, context, ws) {
    console.log('handle access', data)
    context.config = {
      access: {
        host: data.domain,
        credential: {
          accesskey: data.accessKey || data.accesskey,
          address: data.address,
          password: data.password,
          context: {}
        }
      }
    }
    context.console = new Console({ ...context.config, client: { context, ws } })
  }

  handleExit(data, context, ws) {
    context.console?.handleExit(data);
    this.send('exit', data, context, ws)
  }

  handleRequest(id, data, context, ws) {
    context.console?.handleClientRequest(id, data)
  }
}