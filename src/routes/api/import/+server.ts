import { error, json } from '@sveltejs/kit';
import { UserError } from '#lib/server/docx/edit.js';
import { importPackage } from '#lib/server/exchange.js';
import type { RequestHandler } from './$types';

/** POST multipart `file` (.dokstep) → { workflows, runs, droppedMarks }. Adds, never overwrites. */
export const POST: RequestHandler = async ({ request }) => {
	const file = (await request.formData()).get('file');
	if (!(file instanceof File)) error(400, 'Немає файлу');
	try {
		return json(await importPackage(new Uint8Array(await file.arrayBuffer())));
	} catch (e) {
		if (e instanceof UserError) error(400, e.message);
		console.error('Import failed:', e);
		error(500, 'Не вдалося імпортувати файл');
	}
};
