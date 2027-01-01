import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { getBlogPosts, getDevPosts } from '@/lib/blog';
import { getSlides } from '@/lib/slides';

export async function getStaticPaths() {
	const card = (path: string, title: string) => ({ params: { path }, props: { title } });
	return [
		...(await getBlogPosts()).map(({ id, data }) => card(`articles/${id}`, data.title)),
		...(await getDevPosts()).map(({ id, data }) => card(`articles/dev/${id}`, data.title)),
		...(await getSlides()).map(({ slug, entry }) => card(`slides/${slug}`, entry.data.title)),
	];
}

// GuguruSansCode では半角を 0.5 文字として行の長さを見積もる。
function lineLength(text: string) {
	return Array.from(text).reduce((sum, char) => sum + (char.charCodeAt(0) < 128 ? 0.5 : 1), 0);
}

const words = new Intl.Segmenter('ja', { granularity: 'word' });

function wrapTitle(title: string, limit: number): string {
	const length = lineLength(title);
	if (length <= limit) return title;

	// 句読点・見出しの区切りを優先し、残りの行にも同程度の文字数を残す。
	const target = length / Math.ceil(length / limit);
	let bestScore = Infinity;
	let split = 0;
	for (const { index } of words.segment(title)) {
		const left = title.slice(0, index).trimEnd();
		const right = title.slice(index).trimStart();
		const width = lineLength(left);
		if (width > limit) break;
		if (!width || /[「『【（(]$/.test(left) || /^[、。！？）」』】ーっゃゅょ]/.test(right)) continue;

		if (/\d$/.test(left) && /^[つ年月日回個人件]/.test(right)) continue;
		if (/\d年$/.test(left) && right.startsWith('後')) continue;

		let score = Math.abs(width - target);
		if (/[！？。]$/.test(left)) score -= 6;
		else if (left.endsWith('】') || right.startsWith('- ')) score -= 3;
		else if (/[、-]$/.test(left)) score -= 2;
		if (!/[！？。]$/.test(left) && /^(は|が|を|に|で|と|も|の|へ|って|する|いる)/.test(right)) score += 4;
		if (score < bestScore) {
			bestScore = score;
			split = index;
		}
	}
	// 長い英単語など、分割できない場合は Sharp に任せる。
	if (!split) return title;
	return title.slice(0, split).trimEnd() + '\n' + wrapTitle(title.slice(split).trimStart(), limit);
}

async function renderTitle(title: string, size = 68): Promise<{ data: Buffer; height: number }> {
	const text = wrapTitle(title, 984 / size).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
	const { data, info } = await sharp({
		text: {
			text: `<span foreground="#1e293b">${text}</span>`,
			font: `GuguruSansCode Bold ${size}`,
			fontfile: process.cwd() + '/public/fonts/GuguruSansCode-Bold.woff2',
			width: 984,
			wrap: 'word-char',
			spacing: Math.round(size * 0.28),
			rgba: true,
		},
	}).png().toBuffer({ resolveWithObject: true });
	if (info.height > 336 && size > 32) return renderTitle(title, size - 6);
	if (info.height > 336) {
		const resized = await sharp(data).resize({ height: 336 }).toBuffer({ resolveWithObject: true });
		return { data: resized.data, height: resized.info.height };
	}
	return { data, height: info.height };
}

export const GET: APIRoute = async ({ props }) => {
	const title = await renderTitle(props.title);
	const { data: logo, info } = await sharp('src/assets/topi-log.png').resize({ height: 60 }).png().toBuffer({ resolveWithObject: true });
	const background = Buffer.from(`<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
		<rect width="1200" height="630" fill="#e0f2fe"/>
		<rect x="36" y="36" width="1128" height="558" fill="white"/>
		<path d="M108 454H1092" stroke="#bae6fd" stroke-width="3" stroke-dasharray="9 9"/>
	</svg>`);
	const png = await sharp(background).composite([
		{ input: title.data, left: 108, top: Math.round(245 - title.height / 2) },
		{ input: logo, left: 1092 - info.width, top: 494 },
	]).png().toBuffer();
	return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
