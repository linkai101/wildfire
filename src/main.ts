import { Game } from './core/Game';
import { tidyPageUrl } from './core/pageUrl';

// The root, with only the query arguments the game takes (before it reads them).
tidyPageUrl();

const container = document.getElementById('app');
if (!container) throw new Error('#app missing');
Game.create(container)
  .then((game) => game.start())
  .catch((err) => {
    console.error(err);
    container.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
  });
