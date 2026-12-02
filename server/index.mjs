import path from 'node:path';
import { classify } from './classifier.mjs';
import { createServer } from './app.mjs';

const port = Number(process.env.API_PORT || 5050);
const { server, flush } = createServer({
  dataDir: path.resolve(process.env.DATA_DIR || 'data'),
  buildDir: path.resolve('build'),
  secureCookies: process.env.SECURE_COOKIES === '1',
  classify,
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${port} is in use. Set API_PORT to another port.` : err);
  process.exit(1);
});
server.listen(port, () => console.log(`Server ready on http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => { flush(); process.exit(0); });
