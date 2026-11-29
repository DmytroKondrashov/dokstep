/**
 * The next document number: the last group of digits + 1, keeping its width and everything
 * around it — «45-к» → «46-к», «EC-045» → «EC-046», «№ 229-АД» → «№ 230-АД», «99» → «100».
 * Null when there are no digits.
 */
export function nextNumber(value: string): string | null {
	const m = [...value.matchAll(/\d+/g)].at(-1);
	if (!m || m.index === undefined) return null;
	const next = String(BigInt(m[0]) + 1n).padStart(m[0].length, '0');
	return value.slice(0, m.index) + next + value.slice(m.index + m[0].length);
}
