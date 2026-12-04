import { Game } from './core/Game';

const container = document.getElementById('app');
if (!container) throw new Error('#app missing');
new Game(container).start();
