// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals {
			db: import('#lib/server/db/index.ts').ORM;
		}
	}
}

export {};
