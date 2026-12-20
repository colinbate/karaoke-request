import type { Cookies } from '@sveltejs/kit';
import { getId } from '../random.ts';
import { SESSION_KEY } from '../types.ts';

// A shared screen must neither read the owner's requests nor claim them for a singer.
export function guestSession(cookies: Pick<Cookies, 'get' | 'set'>, kiosk: boolean) {
	if (kiosk) return null;
	const current = cookies.get(SESSION_KEY);
	if (current) return current;
	const id = getId();
	cookies.set(SESSION_KEY, id, { path: '/' });
	return id;
}

export function requestSession(cookies: Pick<Cookies, 'get'>, kiosk: boolean) {
	return kiosk ? `kiosk:${getId()}` : cookies.get(SESSION_KEY);
}
