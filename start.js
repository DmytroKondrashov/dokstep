// Production entry for a checkout: `npm start` (after `npm run build`). Data goes to ./data.
// Installed from npm, use the `dokstep` command instead (bin/dokstep.js).
import { start } from './server.js';

const port = Number(process.env.PORT ?? 3000);
// this computer only by default: there is no login, so HOST=0.0.0.0 shares all data on the network
const host = process.env.HOST ?? '127.0.0.1';
await start({ port, host });
console.log(`Dokstep: http://localhost:${port}`);
