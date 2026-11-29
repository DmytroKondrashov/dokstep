import { type Key, type Params, translate } from '#lib/i18n/translate.js';

/**
 * A problem to show to the user (not a bug). Carries an i18n key, so each endpoint can answer
 * in the requester's language; the plain message is the Ukrainian text (logs, tests).
 */
export class UserError extends Error {
	constructor(
		readonly key: Key,
		readonly params?: Params
	) {
		super(translate('uk', key, params));
	}
}
