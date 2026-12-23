import './style.css';
import { Game } from './game/Game.js';

const game = new Game();
if (import.meta.env.DEV) window.__omUniverseGame = game;
