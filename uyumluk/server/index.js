// Entry point: node server/index.js

import http from 'node:http';
import { loadConfig } from './config.js';
import { createApp } from './app.js';

const cfg = loadConfig();
const app = createApp(cfg);

const server = http.createServer((req, res) => {
  app.handle(req, res);
});
server.headersTimeout = 20_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;

server.listen(cfg.port, cfg.host, () => {
  cfg.log(`${cfg.appName} listening on http://${cfg.host}:${cfg.port} (public: ${cfg.publicUrl}, ekşi doğrulama: ${cfg.verify})`);
  if (cfg.verify === 'dev') cfg.log('WARNING: EKSI_VERIFY=dev — anyone can claim any nick. Use only locally.');
});

let closing = false;
function shutdown(sig) {
  if (closing) return;
  closing = true;
  cfg.log(`${sig}: shutting down`);
  server.close(() => {
    app.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
