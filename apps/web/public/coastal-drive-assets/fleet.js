'use strict';

// A photographed-style turntable for each body. Every tile has the same
// registration, so perspective, paint and light can change independently.
const VehicleFleet = (() => {
  const garageAngles = [0, 3, 6, 9, 12, 15, 18, 24, 31, 38];
  const trafficAngles = [0, 3, 6, 9, 12, 15, 18, 22, 26, 30, 34, 38];
  // Width, length and height in road meters, followed by the two lamp centers
  // at each original angle. UV coordinates are relative to the visible body.
  const bodies = {
    huracan:  { size: [1.96, 4.52, 1.17], lamps: [[.19,.52,.81,.52],[.35,.53,.87,.49],[.54,.52,.90,.45]] },
    skyline:  { size: [1.78, 4.60, 1.36], lamps: [[.178,.446,.824,.446],[.36,.47,.874,.45],[.553,.505,.919,.443]] },
    sf90:     { size: [1.97, 4.71, 1.19], lamps: [[.164,.427,.834,.427],[.327,.475,.899,.46],[.496,.49,.937,.454]] },
    sedan:    { size: [1.83, 4.57, 1.46], lamps: [[.17,.44,.83,.44],[.59,.43,.94,.40]] },
    hatch:    { size: [1.77, 4.08, 1.50], lamps: [[.15,.46,.85,.46],[.59,.46,.94,.39]] },
    crossover:{ size: [1.92, 4.61, 1.69], lamps: [[.16,.40,.85,.40],[.59,.41,.95,.35]] },
    van:      { size: [1.99, 4.96, 2.10], lamps: [[.12,.43,.90,.42],[.56,.43,.97,.36]] },
  };
  const previewRows = Object.keys(bodies);
  const limit = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function halo(stops) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d');
    const color = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    for (const [position, value] of stops) color.addColorStop(position, value);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 96, 96);
    return canvas;
  }

  return class VehicleFleet {
    constructor(onLoad, environment) {
      this.onLoad = onLoad;
      this.images = new Map();
      this.playerPrefix = '';
      this.finish = environment && typeof VehicleFinish === 'function' ? new VehicleFinish(environment) : null;
      this.shadow = halo([[0,'#090b13e3'],[.55,'#0a0c14bc'],[.83,'#15172256'],[1,'#14172200']]);
      this.redGlow = halo([[0,'#ffb6a5ee'],[.14,'#ff544ce8'],[.42,'#fa333580'],[1,'#ed244100']]);
      this.loadSheet('garage-preview', true);
    }

    preparePlayer(model, paint, night) {
      const prefix = model + '-' + paint;
      if (this.playerPrefix !== prefix) {
        for (const phase of ['-day', '-night']) this.images.delete(this.playerPrefix + phase);
        this.playerPrefix = prefix;
      }
      this.image(model, false, night, true, paint);
    }

    image(model, alternate, night, priority, paint) {
      const variant = paint ? '-' + paint : alternate ? '-alt' : '';
      const key = model + variant + (night ? '-night' : '-day');
      return this.loadSheet(key, priority);
    }

    loadSheet(key, priority) {
      let entry = this.images.get(key);
      if (!entry) {
        const image = new Image();
        entry = { image, ready: false };
        this.images.set(key, entry);
        image.decoding = 'async';
        if (priority) image.fetchPriority = 'high';
        const ready = () => {
          if (this.images.get(key) !== entry) return;
          entry.ready = true; this.onLoad();
        };
        image.onload = () => {
          if (typeof image.decode === 'function') image.decode().then(ready, ready);
          else ready();
        };
        image.src = '/coastal-drive-assets/vehicles/' + key + '.webp';
      }
      const firstViewReady = key === 'garage-preview' && entry.image.complete && entry.image.naturalWidth > 0;
      return entry.ready || firstViewReady ? entry.image : null;
    }

    draw(ctx, project, view, model, x, z, steer = 0, alternate = false, braking = false, speed = 0) {
      const body = bodies[model];
      const garage = body.lamps.length === 3;
      const yaw = view.bearing(x, z) + steer;
      const cameraAngle = Math.min(Math.abs(yaw) * 180 / Math.PI, 38);
      // The chase camera trails slightly inside the lane. Keep straight-line
      // driving on the original rear view so its badges retain their handedness.
      const degrees = garage && cameraAngle < 18
        ? 18 * limit((cameraAngle-3.25)/(18-3.25), 0, 1)
        : cameraAngle;
      const shade = view.shade(x, z);
      const nightDominant = shade > .5;
      const paint = garage ? view.playerPaint : null;
      const first = this.image(model, alternate, nightDominant, garage, paint);
      const second = shade > .015 && shade < .985 ? this.image(model, alternate, !nightDominant, garage, paint) : null;
      const day = nightDominant ? second : first;
      const dark = nightDominant ? first : second;
      const preview = !day && !dark ? this.loadSheet('garage-preview', true) : null;
      if (!day && !dark && !preview) return false;

      const [width, length, height] = body.size;
      const cos = Math.cos(steer), sin = Math.sin(steer);
      // Project actual tires, bumper corners, mirrors and roof crown. Bounding
      // the sprite at a single depth would make long vans slide on close passes.
      const point = (side, y, along) => project(x + side*cos + along*sin, y, z + along*cos - side*sin);
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      function include(side, y, along) {
        const [px, py] = point(side * width, y, along * length);
        left = Math.min(left, px);
        right = Math.max(right, px);
        top = Math.min(top, py);
        bottom = Math.max(bottom, py);
      }
      for (const side of [-1,1]) {
        include(side * .445, 0, -.334);
        include(side * .445, 0, .31);
        include(side * .45, .24, -.488);
        include(side * .455, .30, .455);
        include(side * .50, height * .45, -.35);
        include(side * .535, height * .55, .14);
        include(side * .35, height, garage && model !== 'skyline' ? .12 : .18);
        include(side * .35, height * .98, -.16);
      }
      if (right < -3 || left > view.width + 3 || top > view.height + 3) return true;
      const w = Math.max(1, right-left), h = Math.max(1, bottom-top);
      const angles = garage ? garageAngles : trafficAngles;
      let upper = 1;
      while (upper < angles.length - 1 && angles[upper] < degrees) upper++;
      const lower = upper - 1;
      const between = (degrees-angles[lower]) / (angles[upper]-angles[lower]);
      const mirrored = yaw > 0;
      // At a few pixels wide, use a single direction. Close views blend the
      // registered tiles so a swipe never snaps from one angle to another.
      const poseMix = w > 32 ? limit((between-.20)/.60, 0, 1) : Math.round(between);
      const cellW = garage ? 438 : 276, cellH = garage ? 322 : 234;
      const night = view.night;
      const position = view.travel + z;
      const detail = this.finish && !preview && w >= 38 && h >= 24 ? this.loadSheet('garage-surfaces', false) : null;
      const poseIndex = poseMix < .5 ? lower : upper;
      const sample = detail && {
        model, row: previewRows.indexOf(model), pose: poseIndex,
        mirrored: mirrored && poseIndex > 0, w, h, x, position,
        steer, angle: degrees, speed, shade,
      };
      ctx.save();
      ctx.translate(left, top);

      const rearGround = point(0, 0, -length*.41)[1];
      const noseGround = point(0, 0, length*.36)[1];
      const shadowH = Math.max(2, Math.min(h*.82, (rearGround-noseGround)*.78 + h*.13));
      ctx.globalAlpha = .83 - night*.16;
      ctx.drawImage(this.shadow, -w*.09, h-shadowH*.74, w*1.18, shadowH);
      ctx.globalAlpha = .80;
      ctx.drawImage(this.shadow, w*.035, h*.915, w*.93, Math.max(1,h*.133));

      const lampData = body.lamps;
      const next = garage && degrees <= 18 ? 1 : lampData.length - 1;
      const t = garage ? (next === 1 ? degrees/18 : (degrees-18)/20) : degrees/38;
      const lampA = lampData[next-1], lampB = lampData[next];
      const lampX = i => {
        const u = lampA[i]+(lampB[i]-lampA[i])*t;
        return (mirrored ? 1-u : u)*w;
      };
      const lampY = i => (lampA[i]+(lampB[i]-lampA[i])*t)*h;
      if (detail && night > .08) {
        const bumper = -length*.46;
        const groundY = point(0,0,bumper)[1] - top;
        const reflectedY = point(0,-height*.57,bumper)[1] - top;
        this.finish.roadReflection(ctx,detail,view,sample,groundY,reflectedY,braking);
      } else if (night > .12 && w > 12) {
        ctx.globalAlpha = night * (braking ? .23 : .12);
        const spread = Math.max(3,w*.25);
        for (const i of [0,2]) {
          ctx.drawImage(this.redGlow, lampX(i)-spread*.5, h*.945, spread, Math.max(3, h*.23));
        }
      }
      if (this.finish && speed > 0 && !view.reduced && w > 32) {
        // Keep the contact patch planted. Tall suspensions roll further than
        // the low coupe and supercar, and both axles follow the same roadway.
        const compliance = height / width;
        const roadWave = Math.sin(position*.23) - .37*Math.sin((position+length)*.41);
        const heave = .0045*compliance*roadWave / (1+speed*.009);
        const lean = garage ? view.bodyRoll*compliance : .0035*compliance*Math.sin(position*.27+x);
        ctx.transform(1,0,lean,1+heave,-lean*h,-heave*h);
      }
      function tile(image, index, opacity) {
        if (opacity < .012) return;
        ctx.globalAlpha = opacity;
        const flip = mirrored && index > 0;
        if (flip) { ctx.save(); ctx.translate(w,0); ctx.scale(-1,1); }
        ctx.drawImage(image, (index%4)*cellW, Math.floor(index/4)*cellH, cellW, cellH, 0, 0, w, h);
        if (flip) ctx.restore();
      }
      // Blend lighting within each direction. Keep an opaque base at dusk.
      function pose(index, opacity) {
        if (!day || !dark) { tile(day || dark, index, opacity); return; }
        if (opacity === 1) {
          tile(day, index, 1);
          tile(dark, index, shade);
        } else {
          const darkOpacity = opacity*shade;
          tile(day, index, opacity*(1-shade)/(1-darkOpacity));
          tile(dark, index, darkOpacity);
        }
      }
      if (preview) {
        const angled = degrees > 8;
        const column = (shade > .5 ? 2 : 0) + Number(angled);
        ctx.save();
        ctx.globalAlpha = 1;
        if (angled && mirrored) { ctx.translate(w,0); ctx.scale(-1,1); }
        const modelRow = previewRows.indexOf(model);
        const previewRow = garage ? modelRow*5 + view.paintIndex : modelRow + 12;
        ctx.drawImage(preview, column*152, previewRow*116, 152, 116, 0, 0, w, h);
        ctx.restore();
      } else {
        if (poseMix < .988) pose(lower, 1);
        if (poseMix > .012) pose(upper, poseMix >= .988 ? 1 : poseMix);
        if (detail) {
          this.finish.surfaces(ctx, detail, view, sample);
          this.finish.wheels(ctx, detail, view, sample);
        }
      }

      if (night > .24 || braking) {
        const diameter = Math.max(1.25, Math.min(w*.12, (model === 'van' ? .067 : .091)*w));
        ctx.globalAlpha = braking ? .7 : night*(w < 23 ? .80 : .32);
        for (const i of [0,2]) {
          ctx.drawImage(this.redGlow, lampX(i)-diameter/2, lampY(i+1)-diameter/2, diameter, diameter);
        }
      }
      ctx.restore();
      return true;
    }
  };
})();
