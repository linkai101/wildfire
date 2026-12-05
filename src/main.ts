import { Game } from './core/Game';

const container = document.getElementById('app');
if (!container) throw new Error('#app missing');
Game.create(container)
  .then((game) => game.start())
  .catch((err) => {
    console.error(err);
    container.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
  });
