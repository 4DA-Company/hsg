module.exports = {
    port: 6698,
    home: 'public',

    system: {
        access: {
            domain: 'ws://213.199.58.37:5000',            
            accesskey: 'GAMRFB',
            password: '0000000',
            address: 'gamer.football.hsg.maya.4da',
            context: {}
        }
    },
    peers: {
        football : 'arena.footy.hsg.maya.4da',
        broadcaster: 'broadcaster.blueskies.hsg.maya.4da',
        team: 'team.manchester.hsg.maya.4da'        
    },

    side: {
        id: 'home',
        address: 'team.manchester.hsg.maya.4da'
    }
}
