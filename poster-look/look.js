(function() {
	// poster-look/shared-stub.ts
	const LIMITS = { videoMimeTypes: [
		"video/mp4",
		"video/quicktime",
		"video/webm"
	] };
	const reelFileProblem = (file, seconds) => LIMITS.videoMimeTypes.includes(file.type) && seconds > 0 ? null : "not a reel";
	// apps/web/src/lib/images.ts
	const encode = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(/* @__PURE__ */ new Error("Encode failed")), type, quality));
	/**
	* Encodes a canvas as WebP where the browser can, else JPEG. Safari and every iPhone browser can't
	* encode WebP and silently hand back a PNG, many times larger, so we check what came back.
	*/
	async function encodeCanvas(canvas, quality = .82) {
		let blob = await encode(canvas, "image/webp", quality);
		if (blob.type !== "image/webp") blob = await encode(canvas, "image/jpeg", quality + .03);
		const contentType = blob.type === "image/webp" ? "image/webp" : "image/jpeg";
		return {
			blob,
			contentType
		};
	}
	[
		...LIMITS.videoMimeTypes,
		".mp4",
		".mov",
		".webm"
	].join(",");
	/** Longest edge of the poster frame. Phones show it full screen until the video starts. */
	const POSTER_EDGE = 1080;
	/** How long a phone gets on its own, to open the video and then for a frame, before it is nudged. */
	const OPEN_ALONE_MS = 3e3;
	const FRAME_ALONE_MS = 1e3;
	/** How long the phone gets, once nudged, to open the video, and to hand over one picture of it. */
	const OPEN_MS = 2e4;
	const FRAME_MS = 4e3;
	const UNREADABLE = "This video format won’t play here. Try exporting it as MP4.";
	/** The events that can mean a video has got somewhere. */
	const PROGRESS = [
		"loadedmetadata",
		"loadeddata",
		"canplay",
		"seeked",
		"timeupdate",
		"error"
	];
	/**
	* True once `ready()` holds; false when the video can't be read, or `ms` have gone by. It looks on the
	* video's events and again every tenth of a second: iPhone Safari doesn't always fire them for a video
	* picked from the library, and waiting on one that never came left the picker spinning for good.
	*/
	function settled(video, ready, ms) {
		return new Promise((resolve) => {
			const finish = (ok) => {
				clearInterval(again);
				clearTimeout(limit);
				for (const type of PROGRESS) video.removeEventListener(type, look);
				resolve(ok);
			};
			const is = () => {
				try {
					return ready();
				} catch {
					return false;
				}
			};
			const look = () => {
				if (is()) finish(true);
				else if (video.error) finish(false);
			};
			const again = setInterval(look, 100);
			const limit = setTimeout(() => finish(is()), ms);
			for (const type of PROGRESS) video.addEventListener(type, look);
			look();
		});
	}
	/**
	* Waits for `ready()`. A phone that is still sitting on the video after `alone` ms (iPhones load little
	* of one until it plays) gets it played, muted, to make it load. False when that didn't help within `ms`.
	*/
	async function coaxed(video, ready, alone, ms) {
		if (await settled(video, ready, alone)) return true;
		video.play().catch(() => void 0);
		const ok = await settled(video, ready, ms);
		video.pause();
		return ok;
	}
	/** Brings the video to a frame a little way in. False when the phone won't hand one over. */
	function frame(video) {
		const probe = document.createElement("canvas");
		probe.width = probe.height = 4;
		const context = probe.getContext("2d", { willReadFrequently: true });
		video.currentTime = Math.min(.5, video.duration / 2);
		return coaxed(video, () => {
			if (!context || video.seeking || video.readyState < video.HAVE_CURRENT_DATA) return false;
			context.clearRect(0, 0, 4, 4);
			context.drawImage(video, 0, 0, 4, 4);
			return context.getImageData(0, 0, 4, 4).data.some((value, i) => i % 4 === 3 && value > 0);
		}, FRAME_ALONE_MS, FRAME_MS);
	}
	/**
	* Reads a picked video's size and length in the browser and grabs a poster frame, so there is something
	* to show instantly while the video loads. Throws a message to show when the clip can't be used.
	*/
	async function prepareVideo(file) {
		const ext = file.name.split(".").pop()?.toLowerCase();
		const contentType = file.type || {
			mp4: "video/mp4",
			m4v: "video/mp4",
			mov: "video/quicktime",
			webm: "video/webm"
		}[ext ?? ""] || "";
		const previewUrl = URL.createObjectURL(file);
		const video = document.createElement("video");
		video.muted = true;
		video.playsInline = true;
		video.preload = "auto";
		video.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
		document.body.append(video);
		try {
			video.src = previewUrl;
			const opened = () => video.readyState >= video.HAVE_METADATA;
			if (!await coaxed(video, opened, OPEN_ALONE_MS, OPEN_MS)) throw new Error(video.error ? UNREADABLE : "This video took too long to open. Try again, or pick a shorter clip.");
			const problem = reelFileProblem({
				type: contentType,
				size: file.size
			}, video.duration);
			if (problem) throw new Error(problem);
			if (!video.videoWidth || !video.videoHeight) throw new Error(UNREADABLE);
			const scale = Math.min(1, POSTER_EDGE / Math.max(video.videoWidth, video.videoHeight));
			const canvas = document.createElement("canvas");
			canvas.width = Math.round(video.videoWidth * scale);
			canvas.height = Math.round(video.videoHeight * scale);
			const context = canvas.getContext("2d");
			context?.fillRect(0, 0, canvas.width, canvas.height);
			if (await frame(video)) context?.drawImage(video, 0, 0, canvas.width, canvas.height);
			else if (video.error) throw new Error(UNREADABLE);
			const poster = await encodeCanvas(canvas, .8).catch(() => {
				throw new Error("Couldn’t make a thumbnail.");
			});
			return {
				file,
				contentType,
				previewUrl,
				poster: poster.blob,
				posterType: poster.contentType,
				width: video.videoWidth,
				height: video.videoHeight,
				durationSeconds: video.duration
			};
		} catch (e) {
			URL.revokeObjectURL(previewUrl);
			throw e;
		} finally {
			video.pause();
			video.removeAttribute("src");
			video.load();
			video.remove();
		}
	}
	// poster-look/look.ts
	const say = (what) => fetch("/result", {
		method: "POST",
		body: JSON.stringify(what)
	}).catch(() => void 0);
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const within = (p, ms) => Promise.race([p, sleep(ms).then(() => Promise.reject(/* @__PURE__ */ new Error(`gave up after ${ms} ms`)))]);
	function level(source, fast = false) {
		const c = document.createElement("canvas");
		c.width = c.height = 8;
		const x = c.getContext("2d", fast ? { willReadFrequently: true } : void 0);
		x.drawImage(source, 0, 0, 8, 8);
		const d = x.getImageData(0, 0, 8, 8).data;
		let light = 0;
		let solid = 0;
		for (let i = 0; i < d.length; i += 4) {
			light += (d[i] + d[i + 1] + d[i + 2]) / 3;
			solid += d[i + 3];
		}
		return {
			light: Math.round(light / 64),
			alpha: Math.round(solid / 64)
		};
	}
	const HIDDEN = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
	const SHOWN = "display:block;width:240px";
	function element(file, css) {
		const v = document.createElement("video");
		v.muted = true;
		v.playsInline = true;
		v.preload = "auto";
		v.style.cssText = css;
		document.body.append(v);
		v.src = URL.createObjectURL(file);
		return v;
	}
	function drop(v) {
		v.pause();
		URL.revokeObjectURL(v.src);
		v.removeAttribute("src");
		v.load();
		v.remove();
	}
	/** What the video says about itself, ten times a second, and what drawing it gives. */
	async function trace(file, css, fast, playAt) {
		const v = element(file, css);
		const t0 = performance.now();
		const at = () => Math.round(performance.now() - t0);
		const notes = [];
		for (const e of [
			"loadedmetadata",
			"loadeddata",
			"canplay",
			"seeking",
			"seeked",
			"play",
			"playing",
			"pause",
			"suspend",
			"stalled",
			"waiting",
			"error"
		]) v.addEventListener(e, () => notes.push(`${at()} ${e}`));
		let last = "";
		let asked = false;
		let sought = false;
		for (let i = 0; i < 80; i++) {
			if (!sought && v.readyState >= 1) {
				sought = true;
				v.currentTime = .5;
			}
			if (!asked && at() >= playAt) {
				asked = true;
				v.play().then(() => notes.push(`${at()} play() ok`), (e) => notes.push(`${at()} play() ${e.name}`));
			}
			const before = at();
			const l = v.readyState >= 2 && !v.seeking ? level(v, fast) : null;
			const took = at() - before;
			const now = `rs${v.readyState}${v.seeking ? " seeking" : ""}${v.paused ? " paused" : ""} ${l ? `light ${l.light} alpha ${l.alpha}` : "not drawn"}${took > 60 ? ` (${took} ms)` : ""}`;
			if (now !== last) notes.push(`${at()} ct${v.currentTime.toFixed(2)} ${now}`);
			last = now;
			if (l && l.alpha > 0 && i > 25) break;
			await sleep(100);
		}
		drop(v);
		return notes;
	}
	/** Waits for Safari to say that a frame has been shown, then draws. */
	async function onFrame(file, css) {
		const v = element(file, css);
		const t0 = performance.now();
		try {
			const shown = new Promise((r) => v.requestVideoFrameCallback(() => r()));
			v.play().catch(() => void 0);
			await within(shown, 12e3);
			return {
				...level(v),
				ms: Math.round(performance.now() - t0),
				ct: v.currentTime
			};
		} finally {
			drop(v);
		}
	}
	async function bitmap(file, css) {
		const v = element(file, css);
		const t0 = performance.now();
		try {
			while (v.readyState < 2 && performance.now() - t0 < 6e3) await sleep(50);
			const b = await within(createImageBitmap(v), 8e3);
			return {
				...level(b),
				size: `${b.width}x${b.height}`,
				ms: Math.round(performance.now() - t0)
			};
		} finally {
			drop(v);
		}
	}
	async function run() {
		await say({
			start: navigator.userAgent,
			secure: isSecureContext,
			codecs: typeof VideoDecoder
		});
		const clips = await (await fetch("/clips.json")).json();
		for (const { name, type } of clips) {
			const blob = await (await fetch(`/clips/${name}`)).blob();
			const file = new File([blob], name, { type });
			await say({
				clip: name,
				mb: +(file.size / 1e6).toFixed(1)
			});
			const tries = [
				["Carza today", async () => {
					const t0 = performance.now();
					const v = await prepareVideo(file);
					return {
						...level(await createImageBitmap(v.poster)),
						size: `${v.width}x${v.height}`,
						kb: Math.round(v.poster.size / 1024),
						ms: Math.round(performance.now() - t0)
					};
				}],
				["trace hidden, as Carza", () => trace(file, HIDDEN, true, 1500)],
				["trace shown", () => trace(file, SHOWN, true, 1500)],
				["trace shown, never played", () => trace(file, SHOWN, false, 1e9)],
				["frame callback, hidden", () => onFrame(file, HIDDEN)],
				["frame callback, shown", () => onFrame(file, SHOWN)],
				["bitmap, hidden", () => bitmap(file, HIDDEN)],
				["bitmap, shown", () => bitmap(file, SHOWN)]
			];
			for (const [way, go] of tries) try {
				await say({
					clip: name,
					way,
					got: await within(go(), 45e3)
				});
			} catch (e) {
				await say({
					clip: name,
					way,
					failed: String(e)
				});
			}
		}
		await say({ done: true });
	}
	run();
})();
