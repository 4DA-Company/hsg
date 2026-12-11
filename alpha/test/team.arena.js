const { FootballArena } = require('framework/arena');
const { SATPMTeam } = require('framework/team');

const arena = new FootballArena();
const homeTeam = new SATPMTeam({ side: 'home' });
const awayTeam = new SATPMTeam({ side: 'away' });

arena.start();
homeTeam.suggestTarget({ col: 2, row: 1 }); // Human playmaker click

const state = arena.snapshot();
arena.submitMove('home', homeTeam.decide(state));
arena.submitMove('away', awayTeam.decide(state));
const delta = arena.step(); // Multicast delta to Seat & Press Room SPs