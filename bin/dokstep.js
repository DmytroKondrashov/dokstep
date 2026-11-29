#!/usr/bin/env node
// `dokstep` / `npx dokstep`: start Dokstep on this computer and open it in the browser.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const DEFAULT_PORT = 3000;

const HELP = `Dokstep ${pkg.version} — documents from your own samples. Free, offline, no AI.

Usage: dokstep [options]

  -p, --port <n>     port (default ${DEFAULT_PORT}; the next free one if taken)
      --host <addr>  address to listen on (default 127.0.0.1 = this computer only).
                     --host 0.0.0.0 opens Dokstep to your network — there is no login,
                     so anyone on the network can see all processes and cases.
  -d, --data <dir>   where the data is kept (default: ${defaultDataDir()})
      --no-open      do not open the browser
  -v, --version      show the version
  -h, --help         show this help

Environment variables PORT, HOST and DATA_DIR work as well.
Data stays when you update: npx dokstep@latest`;

/** Per-user data folder, outside the program, so updates never touch it. */
function defaultDataDir() {
	const home = homedir();
	if (process.platform === 'win32')
		return join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Dokstep');
	if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'Dokstep');
	return join(process.env.XDG_DATA_HOME || join(home, '.local', 'share'), 'dokstep');
}

function fail(message) {
	console.error(`dokstep: ${message}`);
	process.exit(1);
}

// node:sqlite works without a flag from Node 22.13
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13))
	fail(
		`Node.js 22.13 or newer is needed (this is ${process.versions.node}). Get it at https://nodejs.org`
	);

let args;
try {
	args = parseArgs({
		options: {
			port: { type: 'string', short: 'p' },
			host: { type: 'string' },
			data: { type: 'string', short: 'd' },
			'no-open': { type: 'boolean' },
			version: { type: 'boolean', short: 'v' },
			help: { type: 'boolean', short: 'h' }
		}
	}).values;
} catch (e) {
	fail(`${e.message}\nRun "dokstep --help" for the options.`);
}
if (args.help) {
	console.log(HELP);
	process.exit(0);
}
if (args.version) {
	console.log(pkg.version);
	process.exit(0);
}

const host = args.host ?? process.env.HOST ?? '127.0.0.1';
const firstPort = Number(args.port ?? process.env.PORT ?? DEFAULT_PORT);
if (!Number.isInteger(firstPort) || firstPort < 1 || firstPort > 65535)
	fail(`invalid port "${args.port}"`);
process.env.DATA_DIR = resolve(args.data ?? process.env.DATA_DIR ?? defaultDataDir());
const shouldOpen = !args['no-open'] && process.env.BROWSER !== 'none' && !process.env.CI;

// Node 22 prints an "experimental" warning for node:sqlite: not useful to users
const emit = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
	const text = typeof warning === 'string' ? warning : warning?.message;
	if (/SQLite/i.test(text ?? '')) return;
	emit.call(process, warning, ...rest);
};

const browserHost =
	host === '0.0.0.0' || host === '::' ? 'localhost' : host.includes(':') ? `[${host}]` : host;
const urlOf = (port) => `http://${browserHost}:${port}`;

function openBrowser(url) {
	if (!shouldOpen) return;
	const [cmd, cmdArgs] =
		process.platform === 'win32'
			? ['cmd', ['/s', '/c', 'start', '""', '/b', url]]
			: process.platform === 'darwin'
				? ['open', [url]]
				: ['xdg-open', [url]];
	try {
		const child = spawn(cmd, cmdArgs, {
			stdio: 'ignore',
			detached: true,
			windowsHide: true,
			windowsVerbatimArguments: true
		});
		child.on('error', () => {}); // no browser to open (e.g. a server): the address is printed anyway
		child.unref();
	} catch {}
}

/** Is Dokstep already answering on this port? Then a second copy just opens it. */
async function isDokstep(port) {
	try {
		const res = await fetch(urlOf(port), { method: 'HEAD', signal: AbortSignal.timeout(1500) });
		return res.headers.has('x-dokstep');
	} catch {
		return false;
	}
}

const { start } = await import('../server.js');
let started = false;
for (let port = firstPort; port < firstPort + 20 && port <= 65535; port++) {
	try {
		await start({ port, host, version: pkg.version });
		const url = urlOf(port);
		console.log(`\n  Dokstep ${pkg.version} is running: ${url}\n`);
		console.log(`  Data:  ${process.env.DATA_DIR}`);
		if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1')
			console.log(
				`  Warning: open to the network (${host}). There is no login — anyone who can reach this address sees all data.`
			);
		console.log('  Stop:  Ctrl+C\n');
		openBrowser(url);
		started = true;
		break;
	} catch (e) {
		if (e.code === 'EADDRINUSE') {
			if (await isDokstep(port)) {
				console.log(`Dokstep is already running: ${urlOf(port)}`);
				openBrowser(urlOf(port));
				process.exit(0);
			}
			if (args.port || process.env.PORT) fail(`port ${port} is taken. Choose another with --port.`);
			continue;
		}
		if (e.code === 'EACCES') fail(`no permission to use port ${port}. Choose another with --port.`);
		if (e.code === 'EADDRNOTAVAIL') fail(`this computer has no address ${host}.`);
		fail(e.message);
	}
}
if (!started)
	fail(`ports ${firstPort}–${firstPort + 19} are all taken. Choose another with --port.`);
