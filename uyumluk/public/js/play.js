// Player page: a real, server-scored attempt.
import { pageData } from './lib.js';
import { mountPlayer, serverAdapter } from './player.js';

const data = pageData();
mountPlayer(document.getElementById('player'), serverAdapter(data.attemptId), {
  onDone: (s) => {
    location.href = s.code ? `/s/${s.code}` : `/t/${data.slug}`;
  },
});
