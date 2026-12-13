// Store the original image once, outside the frequently synced display state.
export async function intermissionImage(
	eventCode: string,
	change?: File | null
): Promise<Blob | undefined> {
	const db = await new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('karaoke-intermission', 1);
		request.onupgradeneeded = () => request.result.createObjectStore('images');
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	try {
		return await new Promise<Blob | undefined>((resolve, reject) => {
			const transaction = db.transaction('images', change === undefined ? 'readonly' : 'readwrite');
			const images = transaction.objectStore('images');
			if (change === null) images.delete(eventCode);
			else if (change) images.put(change, eventCode);
			const read = images.get(eventCode);
			transaction.oncomplete = () => resolve(read.result);
			transaction.onabort = () => reject(transaction.error);
		});
	} finally {
		db.close();
	}
}
