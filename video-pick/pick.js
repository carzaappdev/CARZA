// ../../../../../../../home/user/carza/packages/shared/src/logic/video-metadata.ts
/**
* Takes out of an MP4 / MOV (ISO base media, QuickTime) whatever says where it was shot, before it is
* uploaded. A phone writes that into the file's tags; drones, action cameras, dashcams and some cars
* record it as a track of its own, or in blocks no track mentions. So the file keeps what plays it, and
* the rest is blanked:
* - In `moov` (the index): the movie header and the picture, sound and timecode tracks stay. Tags, vendor
*   boxes and every other track are renamed `free`, a box every reader skips, and their contents zeroed.
* - Everywhere else: the bytes those tracks use stay. The rest of `mdat` and any other box is zeroed, and
*   what follows the last box is cut off.
* Nothing is re-encoded and nothing moves, so every offset in the file stays valid.
*
* Where it can't tell which bytes a played track uses, or fragments (`moof`) say so instead of `moov`,
* only `moov` is cleaned (and a fragmented file keeps its tracks, since its fragments name them).
* Any other container (WebM, ...) is left as it is, and so is the file where `Blob` cannot hand over its
* bytes (React Native's cannot): the caller then uploads what it was given.
* The file is never read whole: box headers, then `moov` alone.
*/
const MAX_MOOV = 67108864;
const PLAYED_TRACKS = /* @__PURE__ */ new Set([
	"vide",
	"soun",
	"tmcd"
]);
const KEPT_IN_MOOV = /* @__PURE__ */ new Set([
	"mvhd",
	"iods",
	"trak",
	"mvex"
]);
const KEPT_IN_TRAK = /* @__PURE__ */ new Set([
	"tkhd",
	"tapt",
	"edts",
	"tref",
	"mdia"
]);
const FREE = new Uint8Array([
	102,
	114,
	101,
	101
]);
/** Blanks are written in blocks of at most this size, so a big one takes no memory to speak of. */
const BLANK = 1048576;
function fourcc(view, at) {
	return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, 4));
}
/** The box starting at `at`, or null when its header is cut short or its size lies. */
function readBox(view, at, end) {
	const readable = Math.min(end, view.byteLength);
	if (at + 8 > readable) return null;
	let size = view.getUint32(at);
	let header = 8;
	if (size === 1) {
		if (at + 16 > readable) return null;
		size = Number(view.getBigUint64(at + 8));
		header = 16;
	} else if (size === 0) size = end - at;
	if (size < header || at + size > end) return null;
	return {
		type: fourcc(view, at + 4),
		at,
		header,
		end: at + size
	};
}
/** The boxes inside `parent`, or null when any of them is malformed. */
function children(view, parent) {
	const boxes = [];
	for (let at = parent.at + parent.header; at < parent.end;) {
		const box = readBox(view, at, parent.end);
		if (!box) return null;
		boxes.push(box);
		at = box.end;
	}
	return boxes;
}
/** Renames the box `free` and blanks what it held. */
function neutralise(view, box) {
	new Uint8Array(view.buffer, view.byteOffset + box.at + 4, 4).set(FREE);
	new Uint8Array(view.buffer, view.byteOffset + box.at + box.header, box.end - box.at - box.header).fill(0);
}
/** The four-character handler type of a track, '' when it has none, null when `mdia` is malformed. */
function handlerOf(view, trak) {
	const mdia = trak.find((b) => b.type === "mdia");
	if (!mdia) return "";
	const inner = children(view, mdia);
	if (!inner) return null;
	const hdlr = inner.find((b) => b.type === "hdlr");
	const at = hdlr ? hdlr.at + hdlr.header + 8 : 0;
	return hdlr && at + 4 <= hdlr.end ? fourcc(view, at) : "";
}
/**
* The numbers in a table: a count `before` bytes into the box, then that many rows. Null when there is no
* such table, or it says it has more than it holds.
*/
function rows(view, table, before, perRow = 1, width = 4) {
	const at = table ? table.at + table.header + before : 0;
	if (!table || at + 4 > table.end) return null;
	const length = view.getUint32(at) * perRow;
	if (at + 4 + length * width > table.end) return null;
	return Array.from({ length }, (_, i) => width === 8 ? Number(view.getBigUint64(at + 4 + i * 8)) : view.getUint32(at + 4 + i * 4));
}
/** Where a track's samples are in the file, or null when its tables don't say. */
function chunksOf(view, trak) {
	let boxes = trak;
	for (const type of [
		"mdia",
		"minf",
		"stbl"
	]) {
		const inner = boxes?.find((b) => b.type === type);
		boxes = inner ? children(view, inner) : null;
	}
	const table = (type) => boxes?.find((b) => b.type === type);
	const starts = rows(view, table("stco"), 4) ?? rows(view, table("co64"), 4, 1, 8);
	if (!starts) return null;
	const stsz = table("stsz");
	const sizes = stsz && view.getUint32(stsz.at + stsz.header + 4) !== 0 ? null : rows(view, stsz, 8);
	const runs = rows(view, table("stsc"), 4, 3);
	let run = 0;
	let sample = 0;
	const chunks = starts.map((start, i) => {
		while ((runs?.[run + 3] ?? Infinity) <= i + 1) run += 3;
		const first = sample;
		sample += runs?.[run + 1] ?? 0;
		return {
			start,
			end: sizes?.slice(first, sample).reduce((at, size) => at + size, start) ?? null
		};
	});
	return sample === sizes?.length ? chunks : starts.map((start) => ({
		start,
		end: null
	}));
}
/**
* Patches `moov` in place. Answers with where the samples of the tracks it keeps are (`played`: none when
* that can't be told, or isn't for `moov` to say) and of those it takes out, or null when something in it
* is unexpected.
*/
function patchMoov(view, moov) {
	const boxes = children(view, moov);
	if (!boxes || boxes.some((b) => b.type === "cmov")) return null;
	const fragmented = boxes.some((b) => b.type === "mvex");
	let played = [];
	let removed = [];
	let known = !fragmented;
	for (const box of boxes) {
		if (!KEPT_IN_MOOV.has(box.type)) neutralise(view, box);
		if (box.type !== "trak") continue;
		const trak = children(view, box);
		const handler = trak && handlerOf(view, trak);
		if (!trak || handler === null) return null;
		const chunks = chunksOf(view, trak);
		if (PLAYED_TRACKS.has(handler)) {
			known &&= chunks !== null;
			played = played.concat(chunks ?? []);
		} else removed = removed.concat(chunks ?? []);
		if (PLAYED_TRACKS.has(handler) || fragmented) trak.filter((b) => !KEPT_IN_TRAK.has(b.type)).forEach((b) => neutralise(view, b));
		else neutralise(view, box);
	}
	return {
		played: known ? played : [],
		removed
	};
}
/** What to blank outside `moov`: everything in `boxes`, and after them, that no played chunk uses. */
function blanks(boxes, played, removed, size) {
	const end = boxes.at(-1)?.end ?? 0;
	const inOrder = [
		...[...played, ...removed].map((chunk) => chunk.start),
		...boxes.map((box) => box.at),
		end
	].sort((a, b) => a - b);
	const next = new Map(inOrder.map((edge, i) => [edge, inOrder[i + 1] ?? size]));
	const used = played.map(({ start, end: known }) => ({
		start,
		end: known ?? next.get(start) ?? size
	})).sort((a, b) => a.start - b.start);
	const edits = [];
	for (const box of boxes) {
		if ([
			"ftyp",
			"styp",
			"moov"
		].includes(box.type)) continue;
		const before = edits.length;
		let at = box.at + box.header;
		for (const chunk of used) {
			if (chunk.start >= box.end) break;
			if (chunk.start > at) edits.push({
				start: at,
				end: chunk.start
			});
			at = Math.max(at, chunk.end);
		}
		if (at < box.end) edits.push({
			start: at,
			end: box.end
		});
		if (box.type !== "mdat" && edits.length > before) edits.push({
			start: box.at + 4,
			end: box.at + 8,
			bytes: FREE
		});
	}
	if (end < size && used.every((chunk) => chunk.end <= end)) edits.push({
		start: end,
		end: size,
		bytes: /* @__PURE__ */ new Uint8Array()
	});
	return edits;
}
async function topLevelBox(file, at) {
	const box = readBox(new DataView(await file.slice(at, at + 16).arrayBuffer()), 0, file.size - at);
	return box && {
		...box,
		at,
		end: at + (box.end - box.at)
	};
}
/**
* A copy of `file` that no longer says where it was shot, or `file` itself when it is not an ISO base
* media file or its index is not as expected. Never throws.
*/
async function stripVideoLocation(file) {
	try {
		const boxes = [];
		/** Reads the boxes that come next, up to the first `moov` or all the way. */
		const readOn = async (toMoov) => {
			for (let at = boxes.at(-1)?.end ?? 0; at < file.size;) {
				const box = await topLevelBox(file, at);
				if (!box) return null;
				boxes.push(box);
				if (toMoov && box.type === "moov") return box;
				at = box.end;
			}
			return null;
		};
		const first = await topLevelBox(file, 0);
		if (!first || first.type !== "ftyp" && first.type !== "styp") return file;
		const moov = await readOn(true);
		if (!moov || moov.end - moov.at > MAX_MOOV) return file;
		const bytes = await file.slice(moov.at, moov.end).arrayBuffer();
		const tracks = patchMoov(new DataView(bytes), {
			...moov,
			at: 0,
			end: bytes.byteLength
		});
		if (!tracks) return file;
		let edits = [{
			start: moov.at,
			end: moov.end,
			bytes
		}];
		if (tracks.played.length) {
			await readOn(false);
			if (!boxes.some((b) => b.type === "moof")) edits = edits.concat(blanks(boxes, tracks.played, tracks.removed, file.size));
		}
		const zeros = new Blob([new Uint8Array(BLANK)]);
		const parts = [];
		let at = 0;
		for (const { start, end, bytes: instead } of edits.sort((a, b) => a.start - b.start)) {
			parts.push(file.slice(at, start));
			if (instead) parts.push(instead);
			else for (let left = end - start; left > 0; left -= BLANK) parts.push(zeros.slice(0, left));
			at = end;
		}
		return new Blob([...parts, file.slice(at)], { type: file.type });
	} catch {
		return file;
	}
}
// pick.ts
const PIECE = 6291456;
const say = (line) => fetch("/said", {
	method: "POST",
	body: JSON.stringify(line)
});
const since = (t) => Math.round(performance.now() - t);
async function send(name, blob) {
	for (let from = 0; from < blob.size; from += PIECE) await new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("PATCH", `/up?name=${encodeURIComponent(name)}&from=${from}`);
		xhr.onloadend = () => xhr.status === 204 ? resolve() : reject(/* @__PURE__ */ new Error(`piece at ${from}: ${xhr.status}`));
		xhr.send(blob.slice(from, from + PIECE));
	});
}
/** Plays the first second and the last, and says how light the picture is there. */
async function plays(src) {
	const video = document.createElement("video");
	video.muted = video.playsInline = true;
	video.src = src;
	const until = async (done) => {
		for (const t = performance.now(); since(t) < 2e4 && !video.error && !done();) await new Promise((r) => setTimeout(r, 50));
		return done();
	};
	const light = () => {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 8;
		const context = canvas.getContext("2d");
		context.drawImage(video, 0, 0, 8, 8);
		const { data } = context.getImageData(0, 0, 8, 8);
		return Math.round(data.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : v), 0) / 192);
	};
	const t = performance.now();
	video.play().catch(() => void 0);
	const began = await until(() => video.currentTime > Math.min(1, video.duration / 2));
	const first = light();
	video.currentTime = Math.max(0, video.duration - .5);
	const said = {
		began,
		first,
		ended: await until(() => video.ended),
		last: light(),
		ms: since(t),
		size: `${video.videoWidth}x${video.videoHeight}`,
		seconds: Number(video.duration.toFixed(2)),
		sound: video.audioTracks?.length,
		error: video.error?.message ?? video.error?.code
	};
	video.removeAttribute("src");
	video.load();
	return JSON.stringify(said);
}
let count = 0;
async function look(from, file, full) {
	const name = `${++count}-${file.name}`;
	try {
		let t = performance.now();
		const clean = await stripVideoLocation(file);
		const cleaned = since(t);
		t = performance.now();
		await send(`clean-${name}`, clean);
		const sent = since(t);
		t = performance.now();
		await send(`picked-${name}`, file);
		await say({
			from,
			name,
			size: file.size,
			changed: clean !== file,
			cleaned,
			sent,
			sentAsPicked: since(t)
		});
		if (full) await say({
			name,
			before: await plays(URL.createObjectURL(file))
		});
		await say({
			name,
			after: await plays(`/stored/clean-${name}`)
		});
	} catch (e) {
		await say({
			from,
			name,
			failed: String(e)
		});
	}
}
const input = document.querySelector("input");
const status = document.querySelector("p");
let picked = 0;
input.onchange = async () => {
	const file = input.files?.[0];
	if (!file) return;
	await look("library", file, false);
	status.textContent = `Looked at ${++picked}`;
	input.value = "";
};
document.querySelector("button").onclick = () => input.click();
const served = await (await fetch("/list")).json();
for (const name of served) {
	status.textContent = `Looking at ${name}`;
	await look("served", new File([await (await fetch(`/clips/${name}`)).blob()], name, { type: name.endsWith("mov") ? "video/quicktime" : "video/mp4" }), true);
}
await say({ ready: navigator.userAgent });
status.textContent = "Ready";
