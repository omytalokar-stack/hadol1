import './style.css';
import { Game } from './game/Game.js';
import { registerPWA } from './pwa.js';

const game = new Game();
registerPWA(document.querySelector('#install-app'));
if (import.meta.env.DEV) window.__omUniverseGame = game;
