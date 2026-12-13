function seconds(value: string | null) {
	if (value === null) return 0;
	if (/^\d+$/.test(value)) return Number(value);
	const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
	if (!match || !value) return NaN;
	return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

export function youtubeVideo(input: string) {
	let url: URL;
	try {
		url = new URL(input);
	} catch {
		return null;
	}
	if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
		return null;
	const host = url.hostname.replace(/^www\./, '');
	let id: string | null | undefined;
	if (host === 'youtu.be') id = url.pathname.slice(1);
	else if (
		['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)
	) {
		id =
			url.pathname === '/watch'
				? url.searchParams.get('v')
				: /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
	}
	if (!id || !/^[\w-]{11}$/.test(id)) return null;
	const start = seconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
	const end = seconds(url.searchParams.get('end'));
	if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || (end && end <= start))
		return null;
	const canonical = `https://www.youtube.com/watch?v=${id}${start ? '&t=' + start : ''}${end ? '&end=' + end : ''}`;
	return { id, start, end, url: canonical };
}
