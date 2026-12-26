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
	const POSTER_EDGE$1 = 1080;
	/** How long the phone gets to open the video, to hand over a first picture, and to go to another place. */
	const OPEN_MS$1 = 2e4;
	const FRAME_MS$1 = 5e3;
	const JUMP_MS = 2e3;
	/** A poster darker than this on average (0 is black, 255 is white) is looked for further into the video. */
	const DARK = 10;
	const UNREADABLE$1 = "This video format won’t play here. Try exporting it as MP4.";
	/** The events that can mean a video has got somewhere. */
	const PROGRESS$1 = [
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
	function settled$1(video, ready, ms) {
		return new Promise((resolve) => {
			const finish = (ok) => {
				clearInterval(again);
				clearTimeout(limit);
				for (const type of PROGRESS$1) video.removeEventListener(type, look);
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
			for (const type of PROGRESS$1) video.addEventListener(type, look);
			look();
		});
	}
	/** What is on the canvas: how solid it is, and how light (both 0 to 255, on average). */
	function look(canvas) {
		const small = document.createElement("canvas");
		small.width = small.height = 8;
		const context = small.getContext("2d", { willReadFrequently: true });
		let solid = 0;
		let light = 0;
		if (context) {
			context.drawImage(canvas, 0, 0, 8, 8);
			context.getImageData(0, 0, 8, 8).data.forEach((value, i) => {
				if (i % 4 === 3) solid += value / 64;
				else light += value / 64 / 3;
			});
		}
		return {
			solid,
			light
		};
	}
	/**
	* Draws the poster: the video's picture a little way in, as many phones record a black first frame, or
	* further on where it begins dark. The video has to be playing: an iPhone loads no picture of it before,
	* and a jump asked for by then never ends, which left every poster made on an iPhone black.
	*/
	async function drawPoster(video, context) {
		const { canvas } = context;
		const drawn = () => {
			if (video.seeking || video.readyState < video.HAVE_CURRENT_DATA) return false;
			context.clearRect(0, 0, canvas.width, canvas.height);
			context.drawImage(video, 0, 0, canvas.width, canvas.height);
			return look(canvas).solid > 0;
		};
		if (!await settled$1(video, drawn, FRAME_MS$1)) return;
		video.pause();
		const { duration } = video;
		for (const place of [
			Math.min(.5, duration / 2),
			duration / 4,
			duration / 2
		]) {
			video.currentTime = place;
			if (!await settled$1(video, drawn, JUMP_MS) || look(canvas).light > DARK) return;
		}
	}
	/**
	* Reads a picked video's size and length in the browser and grabs a poster frame, so there is something
	* to show instantly while the video loads. Throws a message to show when the clip can't be used.
	*/
	async function prepareVideo$1(file) {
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
			video.play().catch(() => void 0);
			if (!await settled$1(video, () => video.readyState >= video.HAVE_METADATA, OPEN_MS$1)) throw new Error(video.error ? UNREADABLE$1 : "This video took too long to open. Try again, or pick a shorter clip.");
			const problem = reelFileProblem({
				type: contentType,
				size: file.size
			}, video.duration);
			if (problem) throw new Error(problem);
			if (!video.videoWidth || !video.videoHeight) throw new Error(UNREADABLE$1);
			const scale = Math.min(1, POSTER_EDGE$1 / Math.max(video.videoWidth, video.videoHeight));
			const canvas = document.createElement("canvas");
			canvas.width = Math.round(video.videoWidth * scale);
			canvas.height = Math.round(video.videoHeight * scale);
			const context = canvas.getContext("2d");
			if (context) {
				await drawPoster(video, context);
				context.globalCompositeOperation = "destination-over";
				context.fillRect(0, 0, canvas.width, canvas.height);
			}
			if (video.error) throw new Error(UNREADABLE$1);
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
	function level(source) {
		const c = document.createElement("canvas");
		c.width = c.height = 8;
		const x = c.getContext("2d");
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
	async function timed(prepare, file) {
		const t0 = performance.now();
		const v = await prepare(file);
		const ms = Math.round(performance.now() - t0);
		const b = await createImageBitmap(v.poster);
		URL.revokeObjectURL(v.previewUrl);
		return {
			...level(b),
			poster: `${b.width}x${b.height}`,
			video: `${v.width}x${v.height}`,
			seconds: v.durationSeconds,
			kb: Math.round(v.poster.size / 1024),
			ms
		};
	}
	/** As a phone in Low Power Mode does: a video that nobody tapped may not play. */
	async function mayNotPlay(go) {
		const { play } = HTMLMediaElement.prototype;
		HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("no", "NotAllowedError"));
		try {
			return await go();
		} finally {
			HTMLMediaElement.prototype.play = play;
		}
	}
	/** Safari can show a video as a picture, in <img>. */
	async function picture(blob) {
		const t0 = performance.now();
		const image = new Image();
		image.src = URL.createObjectURL(blob);
		await image.decode();
		return {
			...level(image),
			size: `${image.naturalWidth}x${image.naturalHeight}`,
			ms: Math.round(performance.now() - t0)
		};
	}
	/** Once a first picture is there: how long each jump takes, and what is drawn after it. */
	async function jumps(file, paused) {
		const v = document.createElement("video");
		v.muted = true;
		v.playsInline = true;
		v.preload = "auto";
		v.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
		document.body.append(v);
		v.src = URL.createObjectURL(file);
		const t0 = performance.now();
		v.play().catch(() => void 0);
		const seen = [];
		try {
			while (v.readyState < 2 && performance.now() - t0 < 8e3) await sleep(20);
			seen.push(`first picture ${Math.round(performance.now() - t0)} ms at ${v.currentTime.toFixed(2)} light ${level(v).light} alpha ${level(v).alpha}`);
			if (paused) v.pause();
			for (const part of [
				.05,
				.25,
				.5,
				.75,
				.1
			]) {
				const t1 = performance.now();
				v.currentTime = v.duration * part;
				while (v.seeking && performance.now() - t1 < 4e3) await sleep(20);
				const l = level(v);
				seen.push(`to ${(v.duration * part).toFixed(2)}: ${v.seeking ? "NEVER ENDED" : `${Math.round(performance.now() - t1)} ms`} rs${v.readyState} light ${l.light} alpha ${l.alpha}`);
			}
			return seen;
		} finally {
			v.pause();
			v.removeAttribute("src");
			v.load();
			v.remove();
		}
	}
	async function run() {
		await say({ start: navigator.userAgent });
		const clips = await (await fetch("/clips.json")).json();
		for (const { name, type } of clips) {
			const blob = await (await fetch(`/clips/${name}`)).blob();
			const file = new File([blob], name, { type });
			await say({
				clip: name,
				mb: +(file.size / 1e6).toFixed(1)
			});
			const tries = [
				["now", () => timed(prepareVideo$1, file)],
				["now, again", () => timed(prepareVideo$1, file)],
				["now, may not play", () => mayNotPlay(() => timed(prepareVideo$1, file))],
				["before", () => timed(prepareVideo, file)],
				["jumps, paused", () => jumps(file, true)],
				["jumps, playing", () => jumps(file, false)],
				["as a picture", () => picture(file)],
				["as a picture, named mp4", () => picture(new Blob([blob], { type: "video/mp4" }))],
				["as a picture, first 2 MB", () => picture(file.slice(0, 2e6, type))],
				["as a picture, first 8 MB", () => picture(file.slice(0, 8e6, type))]
			];
			for (const [way, go] of tries) try {
				await say({
					clip: name,
					way,
					got: await within(go(), 3e4)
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
