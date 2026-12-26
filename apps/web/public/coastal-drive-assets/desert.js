'use strict';

const DesertScenery = (() => {
  const horizonLine = .818;
  const groundColor = '#bf8a59';
  const props = [
    { ratio: .651, meters: 5.4 }, { ratio: .394, meters: 4.7 },
    { ratio: .757, meters: 4.3 }, { ratio: 1.307, meters: 1.65 },
    { ratio: 1.373, meters: .92 }, { ratio: 1.271, meters: .68 },
  ];
  const kinds = [0, 4, 3, 1, 5, 2, 4, 3, 1, 0, 5, 4];

  function noise(id) {
    let n = Math.imul(id ^ (id >>> 16), 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function canvas(width, height) {
    const result = document.createElement('canvas');
    result.width = width;
    result.height = height;
    return result;
  }

  function distantMesas() {
    const picture = canvas(900, 300);
    const pen = picture.getContext('2d');
    const sky = pen.createLinearGradient(0, 0, 0, 250);
    sky.addColorStop(0, '#237fa9');
    sky.addColorStop(.8, '#9fd4df');
    sky.addColorStop(1, '#efc79b');
    pen.fillStyle = sky;
    pen.fillRect(0, 0, 900, 300);
    for (const [layer, color] of ['#b89591', '#a47361', '#965c40'].entries()) {
      pen.fillStyle = color;
      pen.beginPath();
      pen.moveTo(-10, 260);
      for (let x = -90; x < 1000; x += 135) {
        const n = Math.floor(x / 135) + layer * 57;
        const base = 229 + layer * 5;
        const top = base - 13 - noise(n + 5) * (32 + layer * 5);
        const offset = x + layer * 49;
        pen.lineTo(offset, base);
        pen.lineTo(offset + 24, base - 10);
        pen.lineTo(offset + 38, top + 9);
        pen.lineTo(offset + 42, top);
        pen.lineTo(offset + 77, top - noise(n + 1) * 3);
        pen.lineTo(offset + 85, top + 15);
        pen.lineTo(offset + 110, base - 5);
      }
      pen.lineTo(1030, 300);
      pen.lineTo(-10, 300);
      pen.fill();
    }
    pen.fillStyle = groundColor;
    pen.fillRect(0, horizonLine * 300, 900, 62);
    return picture;
  }

  // Show a silhouette immediately while the detailed roadside sheet decodes.
  function simpleProps() {
    const sheet = canvas(960, 640);
    const pen = sheet.getContext('2d');
    for (let i = 0; i < props.length; i++) {
      pen.save();
      pen.translate((i % 3) * 320, Math.floor(i / 3) * 320);
      if (i < 2) {
        pen.strokeStyle = '#626c42';
        pen.lineWidth = 48;
        pen.lineCap = 'round';
        pen.beginPath();
        pen.moveTo(157, 293); pen.lineTo(157, 29);
        pen.moveTo(157, 196); pen.quadraticCurveTo(51, 194, 51, 112);
        pen.moveTo(157, 148); pen.quadraticCurveTo(271, 151, 265, 72);
        pen.stroke();
      } else if (i === 3) {
        pen.fillStyle = '#a76740';
        pen.beginPath();
        for (const [x, y] of [[6,282],[38,167],[97,122],[125,45],[196,16],[257,88],[281,216],[313,279],[248,302],[28,303]]) pen.lineTo(x,y);
        pen.closePath(); pen.fill();
      } else {
        pen.strokeStyle = i === 5 ? '#ad9257' : '#707454';
        pen.lineWidth = i === 2 ? 16 : 6;
        for (let j = 0; j < 24; j++) {
          const x = 12 + noise(j + 2) * 294, y = 18 + noise(j + 92) * 186;
          pen.beginPath(); pen.moveTo(156,304); pen.quadraticCurveTo(144,198,x,y); pen.stroke();
        }
      }
      pen.restore();
    }
    return sheet;
  }

  return class DesertScenery {
    constructor(redraw) {
      this.horizon = distantMesas();
      this.sheet = simpleProps();
      this.reflection = canvas(1024, 122);
      this.updateReflection();
      for (const [key, file] of [['horizon','horizon'], ['sheet','roadside'], ['terrain','ground']]) {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          this[key] = img;
          if (key !== 'terrain') this.updateReflection();
          redraw();
        };
        img.src = '/coastal-drive-assets/scenery/desert-' + file + '.webp';
      }
    }

    updateReflection() {
      const ctx = this.reflection.getContext('2d');
      for (const x of [0, 512]) {
        ctx.drawImage(this.horizon, x, 0, 512, 122);
        for (const [kind, dx, height] of [[0,38,32],[2,169,21],[1,336,43],[3,426,10]]) {
          this.prop(ctx, kind, x + dx, 109, height);
        }
      }
    }

    prop(ctx, kind, x, y, height) {
      const width = height * props[kind].ratio;
      ctx.drawImage(this.sheet, (kind % 3) * 320 + 1, Math.floor(kind / 3) * 320 + 1, 318, 318,
        x - width / 2, y - height, width, height);
    }

    background(ctx, w, h, horizon, cameraX, cameraPan, travel) {
      const width = Math.max(w * 1.20, (horizon + 8) * 3 / horizonLine);
      const height = width / 3;
      const drift = cameraX * 1.1 + cameraPan * .065 + Math.sin(travel / 330) * w * .036;
      const x = (w - width) / 2 + Math.max(-w * .09, Math.min(w * .09, drift));
      ctx.fillStyle = groundColor;
      ctx.fillRect(-8, -8, w + 16, h + 16);
      ctx.drawImage(this.horizon, x, horizon - height * horizonLine, width, height);
      const blendHeight = height * (1 - horizonLine);
      const blend = ctx.createLinearGradient(0, horizon, 0, horizon + blendHeight);
      blend.addColorStop(0, '#bf8a5900');
      blend.addColorStop(.30, '#bf8a5918');
      blend.addColorStop(1, groundColor);
      ctx.fillStyle = blend;
      ctx.fillRect(-8, horizon, w + 16, blendHeight + 1);
    }

    ground(ctx, project, travel, cameraZ, screenWidth, screenHeight, focal) {
      if (!this.terrain) return;
      if (!this.pattern) this.pattern = ctx.createPattern(this.terrain, 'repeat');
      if (!this.pattern) return;
      const tileWidth = 29, tileDepth = 13;
      for (let depth = 220; depth > 1.5;) {
        const next = depth / 1.11;
        const [x, y] = project(0, 0, cameraZ + depth);
        if (y > screenHeight + 4) break;
        const nextY = project(0, 0, cameraZ + next)[1];
        const units = focal / depth;
        const sx = units * tileWidth / this.terrain.width;
        const sy = (nextY - y) / (depth - next) * tileDepth / this.terrain.height;
        const worldZ = travel + cameraZ + depth;
        const offset = (worldZ % tileDepth) / tileDepth * this.terrain.height;
        ctx.save();
        ctx.globalAlpha = .52 * Math.max(0, 1 - depth / 170);
        ctx.fillStyle = this.pattern;
        ctx.translate(x, y);
        ctx.scale(sx, -sy);
        ctx.translate(0, -offset);
        ctx.fillRect((-x - 8) / sx, offset - (nextY - y + .45) / sy, (screenWidth + 16) / sx, (nextY - y + .45) / sy);
        ctx.restore();
        depth = next;
      }
    }

    roadside(objects, ctx, project, side, travel, cameraZ, focal, screenWidth) {
      for (let band = 0; band < 2; band++) {
        const step = band ? 17 : 13;
        const salt = (side < 0 ? 0 : 121) + band * 307;
        const first = Math.floor((travel + cameraZ) / step) - 1;
        const last = Math.ceil((travel + 287) / step);
        for (let i = first; i <= last; i++) {
          const id = i * 31 + salt;
          const z = (i + .15 + noise(id + 2) * .64) * step - travel;
          if (z < cameraZ + 1 || z > 287) continue;
          const kind = kinds[((i * 5 + salt) % kinds.length + kinds.length) % kinds.length];
          const x = side * (band ? 13 + 16 * noise(id + 9) : 6.65 + 3.6 * noise(id + 9));
          const [px, py] = project(x, 0, z);
          const height = props[kind].meters * (.82 + .37 * noise(id + 4)) * focal / (z - cameraZ);
          const width = props[kind].ratio * height;
          if (px + width < -4 || px - width > screenWidth + 4 || height < 1) continue;
          objects.push({ z, draw: () => {
            ctx.save();
            ctx.globalAlpha = 1 - Math.max(0, z - 65) * .0015;
            ctx.fillStyle = '#654b3439';
            ctx.beginPath();
            ctx.ellipse(px + width * .18, py - height * .007, Math.max(1, width * .54), Math.max(.55, height * .035), -.042, 0, 2 * Math.PI);
            ctx.fill();
            this.prop(ctx, kind, px, py, height);
            ctx.restore();
          } });
        }
      }
    }
  };
})();
