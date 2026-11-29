import { backupDatabase } from '#lib/server/db.js';
import type { RequestHandler } from './$types';

/** GET → the whole database as one file: `dokstep-backup-<date>.db`. */
export const GET: RequestHandler = () => {
	const name = `dokstep-backup-${new Date().toISOString().slice(0, 10)}.db`;
	return new Response(backupDatabase() as BodyInit, {
		headers: {
			'Content-Type': 'application/vnd.sqlite3',
			'Content-Disposition': `attachment; filename="${name}"`,
			// personal data: never keep it in a shared or browser cache
			'Cache-Control': 'no-store'
		}
	});
};
