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
const BLANK = 1048576;
const READ = 8388608;
const KEPT_NOTES = /* @__PURE__ */ new Set(["dc45e9bde6d948b7962cd820d923eeef", "47564adc5c4c433f94efc5113cd143a8"]);
function fourcc(view, at) {
	return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, 4));
}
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
function boxesFrom(view, at, end) {
	const boxes = [];
	for (let box = readBox(view, at, end); box; box = readBox(view, box.end, end)) boxes.push(box);
	return boxes;
}
function children(view, parent) {
	const start = parent.at + parent.header;
	const boxes = boxesFrom(view, start, parent.end);
	return (boxes.at(-1)?.end ?? start) === parent.end ? boxes : null;
}
function neutralise(view, box) {
	new Uint8Array(view.buffer, view.byteOffset + box.at + 4, 4).set(FREE);
	new Uint8Array(view.buffer, view.byteOffset + box.at + box.header, box.end - box.at - box.header).fill(0);
}
function handlerOf(view, trak) {
	const mdia = trak.find((b) => b.type === "mdia");
	if (!mdia) return "";
	const inner = children(view, mdia);
	if (!inner) return null;
	const hdlr = inner.find((b) => b.type === "hdlr");
	const at = hdlr ? hdlr.at + hdlr.header + 8 : 0;
	return hdlr && at + 4 <= hdlr.end ? fourcc(view, at) : "";
}
function rows(view, table, before, perRow = 1, width = 4) {
	const at = table ? table.at + table.header + before : 0;
	if (!table || at + 4 > table.end) return null;
	const length = view.getUint32(at) * perRow;
	if (at + 4 + length * width > table.end) return null;
	return Array.from({ length }, (_, i) => width === 8 ? Number(view.getBigUint64(at + 4 + i * 8)) : view.getUint32(at + 4 + i * 4));
}
function unitsOf(view, entry) {
	const settings = boxesFrom(view, entry.at + 86, entry.end);
	const width = (box, at) => (view.getUint8(box.at + box.header + at) & 3) + 1;
	const avc = settings.find((b) => b.type === "avcC");
	if (avc) return {
		width: width(avc, 4),
		header: 1,
		messages: (first) => (first & 31) === 6
	};
	const hevc = settings.find((b) => b.type === "hvcC");
	const kinds = [39, 40];
	return hevc && {
		width: width(hevc, 21),
		header: 2,
		messages: (first) => kinds.includes(first >> 1 & 63)
	};
}
function samplesOf(view, trak) {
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
	const stsd = table("stsd");
	const units = (stsd && children(view, {
		...stsd,
		header: stsd.header + 8
	}))?.map((entry) => unitsOf(view, entry));
	const runs = rows(view, table("stsc"), 4, 3);
	let run = 0;
	let sample = 0;
	const chunks = starts.map((start, i) => {
		while ((runs?.[run + 3] ?? Infinity) <= i + 1) run += 3;
		const first = sample;
		sample += runs?.[run + 1] ?? 0;
		return {
			start,
			first,
			last: sample,
			units: units?.[(runs?.[run + 2] ?? 1) - 1]
		};
	});
	if (sample !== sizes?.length) return chunks.map((chunk) => ({
		...chunk,
		end: null
	}));
	return chunks.flatMap(({ start, first, last, units }) => {
		let at = start;
		return sizes.slice(first, last).map((size) => ({
			start: at,
			end: at += size,
			units
		}));
	});
}
function patchMoov(view, moov, fragmented) {
	const boxes = children(view, moov);
	if (!boxes || boxes.some((b) => b.type === "cmov")) return null;
	const keepTracks = fragmented || boxes.some((b) => b.type === "mvex");
	let played = [];
	let removed = [];
	let known = !keepTracks;
	for (const box of boxes) {
		if (!KEPT_IN_MOOV.has(box.type)) neutralise(view, box);
		if (box.type !== "trak") continue;
		const trak = children(view, box);
		const handler = trak && handlerOf(view, trak);
		if (!trak || handler === null) return null;
		const samples = samplesOf(view, trak);
		if (keepTracks || PLAYED_TRACKS.has(handler)) {
			known &&= samples !== null;
			played = played.concat(samples ?? []);
			trak.filter((b) => !KEPT_IN_TRAK.has(b.type)).forEach((b) => neutralise(view, b));
		} else {
			removed = removed.concat(samples ?? []);
			neutralise(view, box);
		}
	}
	return {
		played: known ? played : [],
		removed
	};
}
function inOrder(boxes, played, removed, size) {
	const edges = [...[...played, ...removed].map((sample) => sample.start), ...boxes.flatMap((box) => [box.at, box.end])].sort((a, b) => a - b);
	const next = new Map(edges.map((edge, i) => [edge, edges[i + 1] ?? size]));
	return played.map((sample) => ({
		...sample,
		end: sample.end ?? next.get(sample.start) ?? size
	})).sort((a, b) => a.start - b.start);
}
function unused(boxes, moov, used, size) {
	const end = boxes.at(-1)?.end ?? 0;
	const edits = [];
	for (const box of boxes) {
		if (box === moov || box === boxes[0]) continue;
		let at = box.at + box.header;
		if (box.type !== "mdat" && at < box.end) edits.push({
			start: box.at + 4,
			end: box.at + 8,
			bytes: FREE
		});
		for (const sample of used) {
			if (sample.start >= box.end) break;
			if (sample.start > at) edits.push({
				start: at,
				end: sample.start
			});
			at = Math.max(at, sample.end);
		}
		if (at < box.end) edits.push({
			start: at,
			end: box.end
		});
	}
	if (used.every((sample) => sample.end <= end)) edits.push({
		start: end,
		end: size,
		bytes: /* @__PURE__ */ new Uint8Array()
	});
	return edits;
}
function withoutNotes(unit, header) {
	const places = [];
	const stay = /* @__PURE__ */ new Set();
	let zeros = 0;
	for (let i = header; i < unit.length; i++) {
		const added = zeros > 1 && unit[i] === 3;
		if (added) [
			i - 2,
			i - 1,
			i + 1
		].forEach((near) => stay.add(near));
		else places.push(i);
		zeros = added || unit[i] ? 0 : zeros + 1;
	}
	places.pop();
	let at = 0;
	const number = () => {
		let total = 0;
		for (; unit[places[at] ?? -1] === 255; at++) total += 255;
		return total + (unit[places[at++] ?? -1] ?? 0);
	};
	let out = null;
	while (at < places.length) {
		const type = number();
		const size = number();
		const note = places.slice(at, at + size);
		at += size;
		const whose = note.slice(0, 16).map((i) => unit[i]?.toString(16).padStart(2, "0"));
		if (type !== 5 || KEPT_NOTES.has(whose.join(""))) continue;
		out ??= unit.slice();
		for (const i of note) if (!stay.has(i)) out[i] = 255;
	}
	return out;
}
async function notes(file, used) {
	let block = /* @__PURE__ */ new Uint8Array();
	let blockAt = 0;
	const read = async (at, length) => {
		if (at < blockAt || at + length > blockAt + block.length) {
			block = new Uint8Array(await file.slice(at, at + Math.max(length, READ)).arrayBuffer());
			blockAt = at;
		}
		return block.subarray(at - blockAt, at - blockAt + length);
	};
	const edits = [];
	for (const { start, end, units } of used) {
		if (!units || end > file.size) continue;
		const found = [];
		let at = start;
		while (at + units.width <= end) {
			const head = await read(at, units.width + 1);
			const from = at + units.width;
			at = head.subarray(0, units.width).reduce((length, byte) => length * 256 + byte, 0) + from;
			if (at > end || !units.messages(head[units.width] ?? 0)) continue;
			const bytes = withoutNotes(await read(from, at - from), units.header);
			if (bytes) found.push({
				start: from,
				end: at,
				bytes
			});
		}
		if (at <= end) edits.push(found);
	}
	return edits.flat();
}
async function topLevelBoxes(file) {
	const boxes = [];
	for (let at = 0; at < file.size;) {
		const box = readBox(new DataView(await file.slice(at, at + 16).arrayBuffer()), 0, file.size - at);
		if (!box) break;
		boxes.push({
			...box,
			at,
			end: at + box.end
		});
		at += box.end;
	}
	return boxes;
}
async function stripVideoLocation(file) {
	try {
		const boxes = await topLevelBoxes(file);
		const moov = boxes.find((b) => b.type === "moov");
		if (!moov || moov.end - moov.at > MAX_MOOV) return file;
		if (boxes[0]?.type !== "ftyp" && boxes[0]?.type !== "styp") return file;
		const bytes = new Uint8Array(await file.slice(moov.at, moov.end).arrayBuffer());
		const fragmented = boxes.some((b) => b.type === "moof");
		const tracks = patchMoov(new DataView(bytes.buffer), {
			...moov,
			at: 0,
			end: bytes.length
		}, fragmented);
		if (!tracks) return file;
		let edits = [{
			start: moov.at,
			end: moov.end,
			bytes
		}];
		if (tracks.played.length) {
			const used = inOrder(boxes, tracks.played, tracks.removed, file.size);
			edits = edits.concat(unused(boxes, moov, used, file.size), await notes(file, used));
		}
		const zeros = new Blob([new Uint8Array(BLANK)]);
		const blank = (length) => Array.from({ length: Math.ceil(length / BLANK) }, (_, i) => zeros.slice(0, length - i * BLANK));
		const parts = [];
		let at = 0;
		for (const { start, end, bytes: instead } of edits.sort((a, b) => a.start - b.start)) {
			if (start < at) continue;
			parts.push(file.slice(at, start), ...instead ? [instead] : blank(end - start));
			at = end;
		}
		return new Blob([...parts, file.slice(at)], { type: file.type });
	} catch {
		return file;
	}
}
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
async function pictures(src) {
	const video = document.createElement("video");
	video.muted = video.playsInline = true;
	video.src = src;
	await video.play();
	video.pause();
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 128;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	const shots = [];
	for (let i = 0; i < 12; i++) {
		const there = new Promise((r) => video.addEventListener("seeked", r, { once: true }));
		video.currentTime = video.duration * (i + .5) / 12;
		await there;
		await new Promise((r) => setTimeout(r, 150));
		context.drawImage(video, 0, 0, 128, 128);
		shots.push(context.getImageData(0, 0, 128, 128).data);
	}
	video.removeAttribute("src");
	video.load();
	return shots;
}
async function compare(a, b) {
	const [one, two] = [await pictures(a), await pictures(b)];
	const far = (x, y) => x.reduce((most, v, i) => Math.max(most, Math.abs(v - y[i])), 0);
	return {
		biggestDifference: Math.max(...one.map((x, i) => far(x, two[i]))),
		fromOneToTheNext: Math.min(...one.slice(1).map((x, i) => far(x, one[i])))
	};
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
		if (full) await say({
			name,
			pictures: await compare(URL.createObjectURL(file), `/stored/clean-${name}`)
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
