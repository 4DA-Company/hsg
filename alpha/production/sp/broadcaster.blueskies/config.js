module.exports = {
  system: {
    host: 'ws://213.199.58.37:5000',
    credential: {
      accesskey: 'BRCBLS',
      password: '0000000',
      address: 'broadcaster.blueskyies.hsg.maya.4da',
      context: {}
    },
    // Multiple Arena SPs this Broadcaster can subscribe to and cover
    peers: {
      footy: 'arena.footy.hsg.maya.4da',
      hoops: 'arena.hoops.hsg.maya.4da',
      puck:  'arena.puck.hsg.maya.4da'
    }
  },
  station: {
    callSign: 'SKY-CAM 1',
    networkName: 'Offside Banana TV',
    angle: 'TOP_DOWN' // 'TOP_DOWN' | 'ISOMETRIC'
  }
};