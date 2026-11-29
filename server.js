// The HTTP server around the SvelteKit build, shared by `npm start` (start.js) and the
// `dokstep` command (bin/dokstep.js).
//
// Dokstep usually runs over plain HTTP on a local machine or network. SvelteKit's server
// assumes HTTPS unless ORIGIN is set, so a form or file upload from http://… would be
// refused as cross-site. Here the protocol is taken from the connection itself (a client
// cannot forge it), so uploads work at any address — localhost, a LAN IP — while the
// cross-site protection stays on. Set ORIGIN to override (e.g. behind an HTTPS proxy).
import http from 'node:http';

/** Response header that tells a second `dokstep` that this port is already Dokstep. */
export const MARKER = 'x-dokstep';

/**
 * Start the server. Set DATA_DIR before calling: the database opens when the build loads.
 * Resolves once listening; rejects with the listen error (e.g. EADDRINUSE).
 */
export async function start({ port, host, version = '' }) {
	process.env.BODY_SIZE_LIMIT ??= '100M'; // example documents and exchange files can be large
	process.env.PROTOCOL_HEADER ??= 'x-dokstep-protocol';
	const header = process.env.PROTOCOL_HEADER.toLowerCase();
	const { handler } = await import('./build/handler.js');

	const server = http.createServer((req, res) => {
		req.headers[header] = req.socket.encrypted ? 'https' : 'http';
		res.setHeader(MARKER, version || '1');
		handler(req, res, () => {
			res.statusCode = 404;
			res.end('Not found');
		});
	});

	await new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, host, () => {
			server.off('error', reject);
			resolve();
		});
	});
	for (const signal of ['SIGINT', 'SIGTERM'])
		process.on(signal, () => {
			server.close(() => process.exit(0));
			// open keep-alive connections would hold the process: don't wait for them
			setTimeout(() => process.exit(0), 1000).unref();
		});
	return server;
}
