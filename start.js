// Production entry: `npm start` (after `npm run build`).
//
// Dokstep usually runs over plain HTTP on a local machine or network. SvelteKit's server
// assumes HTTPS unless ORIGIN is set, so a form or file upload from http://… would be
// refused as cross-site. Here the protocol is taken from the connection itself (a client
// cannot forge it), so uploads work at any address — localhost, a LAN IP — while the
// cross-site protection stays on. Set ORIGIN to override (e.g. behind an HTTPS proxy).
import http from 'node:http';

process.env.BODY_SIZE_LIMIT ??= '100M'; // example documents and exchange files can be large
process.env.PROTOCOL_HEADER ??= 'x-dokstep-protocol';

const header = process.env.PROTOCOL_HEADER.toLowerCase();
const { handler } = await import('./build/handler.js');

const server = http.createServer((req, res) => {
	req.headers[header] = req.socket.encrypted ? 'https' : 'http';
	handler(req, res, () => {
		res.statusCode = 404;
		res.end('Not found');
	});
});

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
server.listen(port, host, () => console.log(`Dokstep: http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'])
	process.on(signal, () => server.close(() => process.exit(0)));
