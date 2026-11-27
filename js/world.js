// world.js - the pixel square: drawing, walking, collisions and taps.
// Everything is drawn with canvas rectangles at 480x270 and scaled up, so there are no image files.

export const W = 480, H = 270;
const WALK_TOP = 118;          // the facades end here; nobody walks into a wall
const SPEED = 72;              // pixels per second
const TALK_RANGE = 30;

// Deterministic "random" so the cobblestones look the same on every load.
function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

const LOOKS = {
  player: { skin: '#f1c7a0', hair: '#5a3a22', shirt: '#2f8f83', legs: '#2b3550' },
  barista: { skin: '#e8b48c', hair: '#2a1d16', shirt: '#f4f1ea', apron: '#3d6b4f', legs: '#3a2f2a' },
  shop: { skin: '#f0c9a8', hair: '#9b9b9b', shirt: '#8e4f8f', legs: '#6b3a6c', bun: true },
  clerk: { skin: '#d9a47c', hair: '#1e1e1e', shirt: '#28406b', legs: '#1f2d4a', cap: '#b8352b' },
};

export class World {
  constructor(canvas, { signs, onArrive, onObject }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.signs = signs;
    this.onArrive = onArrive;
    this.onObject = onObject;
    this.player = { x: 240, y: 236, dir: 1, moving: false, frame: 0 };
    this.target = null;
    this.keys = new Set();
    this.t = 0;
    this.npcs = [
      { id: 'barista', x: 100, y: 132, dir: 1 },
      { id: 'shop', x: 238, y: 132, dir: -1 },
      { id: 'clerk', x: 372, y: 132, dir: -1 },
    ];
    this.cat = { x: 300, y: 244, tx: 300, ty: 244, dir: 1, wait: 2 };
    this.labels = [];
    this.night = 0;
    this.top = 0;       // extra sky above the square when the window is taller than 16:9
    this.bottom = 0;    // extra promenade and sea below it
    this.colliders = [
      { x: 14, y: 120, w: 30, h: 16 }, { x: 52, y: 120, w: 30, h: 16 },   // café tables
      { x: 98, y: 224, w: 36, h: 10 }, { x: 346, y: 224, w: 36, h: 10 },  // benches
      { x: 36, y: 206, w: 10, h: 8 }, { x: 434, y: 214, w: 10, h: 8 },    // tree trunks
      { x: 157, y: 136, w: 6, h: 6 }, { x: 309, y: 136, w: 6, h: 6 },     // lamps
      { x: 438, y: 120, w: 32, h: 12 },                                   // bicycle
    ];
    this.objects = [
      { id: 'fountain', x: 210, y: 162, w: 60, h: 52 },
      { id: 'bench', x: 96, y: 214, w: 40, h: 22 }, { id: 'bench', x: 344, y: 214, w: 40, h: 22 },
      { id: 'tree', x: 20, y: 160, w: 42, h: 56 }, { id: 'tree', x: 418, y: 168, w: 42, h: 56 },
      { id: 'lamp', x: 152, y: 100, w: 16, h: 44 }, { id: 'lamp', x: 304, y: 100, w: 16, h: 44 },
      { id: 'flowers', x: 18, y: 56, w: 124, h: 10 }, { id: 'flowers', x: 172, y: 56, w: 136, h: 10 },
      { id: 'sofa', x: 180, y: 76, w: 80, h: 34 },
      { id: 'table', x: 12, y: 112, w: 72, h: 26 },
      { id: 'clock', x: 386, y: 8, w: 28, h: 28 },
      { id: 'bicycle', x: 436, y: 108, w: 36, h: 26 },
    ];
    this.background = this.paintBackground();
    this.bindInput();
  }

  setNight(amount) { this.night = amount; this.background = this.paintBackground(); }

  /**
   * Fit the canvas to its box. The square itself stays 480x270; a taller box gets more sky above
   * and more sea below, so the game fills the window instead of sitting between empty bands.
   */
  resize(boxW, boxH) {
    if (!boxW || !boxH) return;
    const total = Math.min(Math.round((W * boxH) / boxW), 3 * H);
    const extra = Math.max(0, total - H);
    const top = Math.round(extra * 0.4), bottom = extra - top;
    if (top === this.top && bottom === this.bottom) return;
    this.top = top; this.bottom = bottom;
    this.canvas.height = H + extra;
    this.background = this.paintBackground();
  }

  // ---------- input ----------
  bindInput() {
    const keyMap = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r' };
    window.addEventListener('keydown', (e) => {
      if (e.target.closest('input, textarea, select, button')) return;
      if (keyMap[e.code]) { this.keys.add(keyMap[e.code]); this.target = null; e.preventDefault(); }
      if ((e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space') && this.nearNpc()) {
        e.preventDefault();
        this.onArrive(this.nearNpc().id);
      }
    });
    window.addEventListener('keyup', (e) => { if (keyMap[e.code]) this.keys.delete(keyMap[e.code]); });
    window.addEventListener('blur', () => this.keys.clear());
    this.canvas.addEventListener('pointerdown', (e) => {
      // The canvas uses object-fit: contain, so account for any side bands.
      const r = this.canvas.getBoundingClientRect();
      const scale = Math.min(r.width / this.canvas.width, r.height / this.canvas.height);
      const ox = (r.width - this.canvas.width * scale) / 2, oy = (r.height - this.canvas.height * scale) / 2;
      this.tap((e.clientX - r.left - ox) / scale, (e.clientY - r.top - oy) / scale - this.top);
    });
  }

  tap(x, y) {
    const npc = this.npcs.find((n) => Math.abs(n.x - x) < 10 && y > n.y - 24 && y < n.y + 4);
    if (npc) { this.walkTo(npc.x, npc.y + 18, npc.id); return; }
    if (Math.hypot(this.cat.x - x, this.cat.y - 4 - y) < 10) { this.showLabel('cat', this.cat.x, this.cat.y - 14); return; }
    const obj = this.objects.find((o) => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h);
    if (obj) { this.showLabel(obj.id, obj.x + obj.w / 2, obj.y - 4); return; }
    this.walkTo(x, Math.max(y, WALK_TOP + 6));
  }

  walkTo(x, y, npcId = null) {
    const path = this.findPath(this.player.x, this.player.y, x, y);
    this.target = { x, y, npcId, stuck: 0, path };
  }

  /** A* over a 6 px grid, so a tap behind the fountain walks around it. Answers waypoints. */
  findPath(sx, sy, tx, ty) {
    const C = 6, cols = Math.ceil(W / C), rows = Math.ceil(H / C);
    const cell = (x, y) => [Math.round(x / C), Math.round(y / C)];
    const free = (cx, cy) => cx >= 0 && cy >= 0 && cx < cols && cy < rows && !this.blocked(cx * C, cy * C);
    const [ax, ay] = cell(sx, sy);
    let [bx, by] = cell(tx, ty);
    if (!free(bx, by)) {
      // The goal is inside something (a person, a bench): aim for the nearest free cell around it.
      let best = null;
      for (let r = 1; r < 6 && !best; r++) {
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (free(bx + dx, by + dy) && (!best || Math.hypot(dx, dy) < best.d)) best = { x: bx + dx, y: by + dy, d: Math.hypot(dx, dy) };
        }
      }
      if (!best) return [];
      bx = best.x; by = best.y;
    }
    const key = (x, y) => y * cols + x;
    const open = [{ x: ax, y: ay, g: 0, f: Math.hypot(bx - ax, by - ay) }];
    const came = new Map(), cost = new Map([[key(ax, ay), 0]]);
    while (open.length) {
      open.sort((a, b) => a.f - b.f);
      const cur = open.shift();
      if (cur.x === bx && cur.y === by) {
        const path = [];
        for (let k = key(bx, by); k !== key(ax, ay); k = came.get(k)) path.unshift({ x: (k % cols) * C, y: Math.floor(k / cols) * C });
        return path.filter((_, i) => i % 3 === 2 || i === path.length - 1);
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = cur.x + dx, ny = cur.y + dy;
        if (!free(nx, ny)) continue;
        const g = cur.g + Math.hypot(dx, dy), k = key(nx, ny);
        if (g < (cost.get(k) ?? Infinity)) {
          cost.set(k, g); came.set(k, key(cur.x, cur.y));
          open.push({ x: nx, y: ny, g, f: g + Math.hypot(bx - nx, by - ny) });
        }
      }
    }
    return [];
  }

  showLabel(id, x, y) {
    this.labels = this.labels.filter((l) => l.id !== id);
    this.labels.push({ id, x, y, until: this.t + 3.5 });
    this.onObject(id);
  }

  nearNpc() {
    let best = null, bestD = TALK_RANGE;
    for (const n of this.npcs) {
      const d = Math.hypot(n.x - this.player.x, n.y - this.player.y);
      if (d < bestD) { best = n; bestD = d; }
    }
    return best;
  }

  // ---------- movement ----------
  blocked(x, y) {
    if (x < 6 || x > W - 6 || y < WALK_TOP || y > H - 14) return true;
    if (Math.hypot((x - 240) / 1.25, y - 192) < 26) return true;   // fountain basin
    for (const c of this.colliders) if (x > c.x - 3 && x < c.x + c.w + 3 && y > c.y && y < c.y + c.h + 3) return true;
    for (const n of this.npcs) if (Math.hypot(n.x - x, n.y - y) < 9) return true;
    return false;
  }

  update(dt) {
    this.t += dt;
    const p = this.player;
    let dx = 0, dy = 0;
    if (this.keys.has('l')) dx -= 1;
    if (this.keys.has('r')) dx += 1;
    if (this.keys.has('u')) dy -= 1;
    if (this.keys.has('d')) dy += 1;
    if (!dx && !dy && this.target) {
      const t = this.target;
      while (t.path.length && Math.hypot(t.path[0].x - p.x, t.path[0].y - p.y) < 3) t.path.shift();
      const next = t.path[0] || t;
      const tx = next.x - p.x, ty = next.y - p.y;
      const dist = Math.hypot(tx, ty);
      const arrivedAtNpc = t.npcId && Math.hypot(this.npc(t.npcId).x - p.x, this.npc(t.npcId).y - p.y) < TALK_RANGE - 6;
      const done = !t.path.length && dist < 2;
      if (done || arrivedAtNpc || t.stuck > 0.4) {
        this.target = null;
        if (t.npcId && (arrivedAtNpc || done)) this.onArrive(t.npcId);
      } else { dx = tx / dist; dy = ty / dist; }
    }
    p.moving = !!(dx || dy);
    if (p.moving) {
      const len = Math.hypot(dx, dy);
      const sx = (dx / len) * SPEED * dt, sy = (dy / len) * SPEED * dt;
      const before = { x: p.x, y: p.y };
      if (!this.blocked(p.x + sx, p.y + sy)) { p.x += sx; p.y += sy; }
      else if (!this.blocked(p.x + sx, p.y)) p.x += sx;
      else if (!this.blocked(p.x, p.y + sy)) p.y += sy;
      if (Math.abs(dx) > 0.2) p.dir = dx > 0 ? 1 : -1;
      if (this.target && before.x === p.x && before.y === p.y) this.target.stuck += dt;
      p.frame += dt * 8;
    }
    this.updateCat(dt);
    for (const n of this.npcs) n.dir = this.player.x > n.x ? 1 : -1;
    this.labels = this.labels.filter((l) => l.until > this.t);
  }

  updateCat(dt) {
    const c = this.cat;
    if (c.wait > 0) { c.wait -= dt; return; }
    const dx = c.tx - c.x, dy = c.ty - c.y, d = Math.hypot(dx, dy);
    if (d < 1) {
      c.wait = 3 + Math.random() * 5;
      const spots = [[300, 244], [190, 246], [140, 236], [330, 200], [270, 150]];
      [c.tx, c.ty] = spots[Math.floor(Math.random() * spots.length)];
      return;
    }
    c.x += (dx / d) * 24 * dt; c.y += (dy / d) * 24 * dt;
    c.dir = dx > 0 ? 1 : -1;
  }

  npc(id) { return this.npcs.find((n) => n.id === id); }

  // ---------- drawing ----------
  draw() {
    const g = this.ctx;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.background, 0, 0);
    if (this.bottom > 0) this.drawSea(g);
    g.save();
    g.translate(0, this.top);
    const sprites = [
      { y: 192, draw: () => this.drawFountain(g) },
      { y: 214, draw: () => this.drawTree(g, 41, 214) }, { y: 222, draw: () => this.drawTree(g, 439, 222) },
      { y: 232, draw: () => this.drawBench(g, 98, 224) }, { y: 232, draw: () => this.drawBench(g, 346, 224) },
      { y: 142, draw: () => this.drawLamp(g, 160, 142) }, { y: 142, draw: () => this.drawLamp(g, 312, 142) },
      { y: this.cat.y, draw: () => this.drawCat(g) },
      ...this.npcs.map((n) => ({ y: n.y, draw: () => drawPerson(g, n.x, n.y, LOOKS[n.id], 0, n.dir, false) })),
      { y: this.player.y, draw: () => drawPerson(g, this.player.x, this.player.y, LOOKS.player, this.player.frame, this.player.dir, this.player.moving) },
    ].sort((a, b) => a.y - b.y);
    for (const s of sprites) s.draw();
    g.restore();
    if (this.night > 0) this.drawNight(g);
    g.save();
    g.translate(0, this.top);
    const near = this.nearNpc();
    if (near) this.drawTalkHint(g, near);
    for (const l of this.labels) this.drawLabel(g, l);
    g.restore();
  }

  /** Waves on the sea below the promenade (only when the window is tall enough to show it). */
  drawSea(g) {
    const seaTop = this.top + H + 14;
    const h = this.canvas.height - seaTop;
    if (h <= 4) return;
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    for (let row = 0; row < h; row += 7) {
      for (let i = 0; i < 9; i++) {
        const x = ((i * 61 + row * 23 + this.t * (8 + (row % 3) * 4)) % (W + 40)) - 20;
        g.fillRect(Math.round(x), seaTop + row + 3, 6 + (i % 3) * 2, 1);
      }
    }
    const bx = ((this.t * 6) % (W + 60)) - 30, by = seaTop + Math.min(h - 10, 18) + Math.round(Math.sin(this.t * 2));
    if (h > 24) {
      g.fillStyle = '#f4efe4'; g.fillRect(Math.round(bx), by - 12, 1, 12);
      g.fillStyle = '#f4efe4'; g.fillRect(Math.round(bx) + 1, by - 11, 6, 8);
      g.fillStyle = '#c7412f'; g.fillRect(Math.round(bx) - 6, by, 16, 3);
    }
  }

  drawTalkHint(g, n) {
    const bob = Math.round(Math.sin(this.t * 5) * 1.5);
    const x = n.x - 7, y = n.y - 34 + bob;
    g.fillStyle = '#fffdf6'; g.fillRect(x, y, 14, 10); g.fillRect(x + 4, y + 10, 3, 2);
    g.fillStyle = '#23324a';
    for (let i = 0; i < 3; i++) g.fillRect(x + 3 + i * 3, y + 4, 2, 2);
  }

  drawLabel(g, l) {
    const text = this.labelText(l.id);
    g.font = '8px "Pixelify Sans", monospace';
    const w = Math.ceil(g.measureText(text).width) + 8;
    const x = Math.round(Math.min(Math.max(l.x - w / 2, 2), W - w - 2)), y = Math.round(Math.max(l.y - 12, 2));
    g.fillStyle = 'rgba(20, 30, 48, 0.88)'; g.fillRect(x, y, w, 12);
    g.fillStyle = '#ffe9a8'; g.fillText(text, x + 4, y + 9);
  }

  drawNight(g) {
    g.fillStyle = `rgba(16, 24, 64, ${0.45 * this.night})`;
    g.fillRect(0, 0, W, this.canvas.height);
    g.globalCompositeOperation = 'lighter';
    for (const [x, y] of [[160, 108 + this.top], [312, 108 + this.top]]) {
      const grad = g.createRadialGradient(x, y, 2, x, y + 20, 46);
      grad.addColorStop(0, `rgba(255, 200, 110, ${0.5 * this.night})`);
      grad.addColorStop(1, 'rgba(255, 200, 110, 0)');
      g.fillStyle = grad; g.fillRect(x - 50, y - 30, 100, 100);
    }
    g.globalCompositeOperation = 'source-over';
  }

  drawFountain(g) {
    const cx = 240, cy = 190;
    g.fillStyle = '#8f8576'; ellipse(g, cx, cy + 3, 32, 16);
    g.fillStyle = '#b9ad98'; ellipse(g, cx, cy, 32, 15);
    g.fillStyle = '#4f9cc4'; ellipse(g, cx, cy, 27, 11);
    g.fillStyle = '#7cc2e3';
    for (let i = 0; i < 6; i++) {
      const a = this.t * 0.8 + i;
      g.fillRect(Math.round(cx + Math.cos(a) * 18), Math.round(cy + Math.sin(a) * 6), 3, 1);
    }
    g.fillStyle = '#a89d88'; g.fillRect(cx - 3, cy - 22, 6, 22);
    g.fillStyle = '#c8bda8'; g.fillRect(cx - 7, cy - 24, 14, 4);
    g.fillStyle = '#9fd6ee';
    for (let i = 0; i < 8; i++) {
      const phase = (this.t * 1.6 + i / 8) % 1;
      const side = i % 2 ? 1 : -1;
      g.fillRect(Math.round(cx + side * (2 + phase * 14)), Math.round(cy - 26 + phase * phase * 30 - phase * 8), 1, 2);
    }
  }

  drawTree(g, x, y) {
    g.fillStyle = 'rgba(40, 30, 20, 0.25)'; ellipse(g, x, y + 1, 16, 4);
    g.fillStyle = '#6b4a2e'; g.fillRect(x - 3, y - 18, 6, 18);
    g.fillStyle = '#3f7a3a'; ellipse(g, x, y - 32, 20, 17);
    g.fillStyle = '#55994a'; ellipse(g, x - 4, y - 36, 14, 11);
    g.fillStyle = '#e07a8a';
    for (const [ox, oy] of [[-9, -36], [6, -42], [10, -28], [-3, -26]]) g.fillRect(x + ox, y + oy, 2, 2);
  }

  drawBench(g, x, y) {
    g.fillStyle = '#5d4027'; g.fillRect(x + 2, y + 6, 3, 6); g.fillRect(x + 31, y + 6, 3, 6);
    g.fillStyle = '#9a6a3d'; g.fillRect(x, y, 36, 3); g.fillRect(x, y + 5, 36, 3);
    g.fillStyle = '#b98450'; g.fillRect(x, y, 36, 1);
  }

  drawLamp(g, x, y) {
    g.fillStyle = '#2d2f36'; g.fillRect(x - 1, y - 36, 2, 36); g.fillRect(x - 3, y - 2, 6, 2);
    g.fillStyle = this.night > 0.3 ? '#ffd27a' : '#e9e3cf'; g.fillRect(x - 3, y - 42, 6, 6);
    g.fillStyle = '#2d2f36'; g.fillRect(x - 4, y - 44, 8, 2);
  }

  drawCat(g) {
    const c = this.cat, x = Math.round(c.x), y = Math.round(c.y);
    g.fillStyle = 'rgba(40, 30, 20, 0.25)'; ellipse(g, x, y + 1, 6, 2);
    g.fillStyle = '#e08a3c'; g.fillRect(x - 5, y - 5, 10, 5); g.fillRect(x + (c.dir > 0 ? 3 : -7), y - 8, 4, 4);
    g.fillRect(x + (c.dir > 0 ? 3 : -6), y - 9, 1, 1); g.fillRect(x + (c.dir > 0 ? 6 : -4), y - 9, 1, 1);
    g.fillRect(x + (c.dir > 0 ? -7 : 5), y - 7 + Math.round(Math.sin(this.t * 4)), 2, 4);
  }

  paintBackground() {
    const c = document.createElement('canvas');
    c.width = W; c.height = H + this.top + this.bottom;
    const g = c.getContext('2d');
    paintSky(g, this.top, this.night);
    paintShore(g, this.top + H, this.bottom, this.night);
    g.translate(0, this.top);
    paintGround(g);
    paintCafe(g, this.signs.cafe, this.night);
    paintShop(g, this.signs.shop, this.night);
    paintStation(g, this.signs.station, this.night);
    paintTables(g);
    paintBicycle(g);
    return c;
  }

  labelText(id) { return this.labelFor ? this.labelFor(id) : id; }
}

// ---------- static painting ----------
function ellipse(g, cx, cy, rx, ry) { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill(); }

/** Sky, clouds, hills and the town behind the square, filling `h` pixels above it. */
function paintSky(g, h, night) {
  if (h <= 0) return;
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, night > 0.5 ? '#141c3a' : '#7fc0e8');
  sky.addColorStop(1, night > 0.5 ? '#2b3560' : '#d6eef9');
  g.fillStyle = sky; g.fillRect(0, 0, W, h);
  const r = rng(11);
  if (night > 0.5) {
    g.fillStyle = '#f4efe4';
    for (let i = 0; i < 40; i++) g.fillRect(Math.floor(r() * W), Math.floor(r() * h * 0.7), 1, 1);
  } else {
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      const x = Math.floor(r() * (W - 60)), y = Math.floor(r() * Math.max(1, h * 0.5));
      g.fillRect(x, y + 4, 44, 6); g.fillRect(x + 8, y, 22, 6); g.fillRect(x + 26, y + 2, 12, 4);
    }
  }
  // Hills, then the roofs of the rest of the town, getting closer.
  g.fillStyle = night > 0.5 ? '#26364a' : '#8fae7c';
  for (let x = 0; x < W; x += 2) g.fillRect(x, h - 26 - Math.round(10 * Math.sin(x / 47) + 6 * Math.sin(x / 19)), 2, 40);
  const roofs = [['#c2785c', '#d9c7a4'], ['#b56a4f', '#e6d4b0'], ['#a75c43', '#dcc095']];
  roofs.forEach(([roof, wall], row) => {
    let x = -10 + row * 9;
    while (x < W) {
      const w = 22 + Math.floor(r() * 26), top = h - 18 + row * 5 - Math.floor(r() * 10);
      g.fillStyle = night > 0.5 ? '#2c3550' : wall; g.fillRect(x, top, w, h - top);
      g.fillStyle = night > 0.5 ? '#3a2f3c' : roof; g.fillRect(x - 1, top - 3, w + 2, 3);
      g.fillStyle = night > 0.5 ? '#ffd98a' : '#5f7d93';
      for (let wx = x + 4; wx < x + w - 4; wx += 8) if (r() > 0.4) g.fillRect(wx, top + 3, 3, 4);
      x += w + 1;
    }
  });
}

/** A promenade and the sea below the square, filling `h` pixels from `y`. */
function paintShore(g, y, h, night) {
  if (h <= 0) return;
  g.fillStyle = '#b9ab95'; g.fillRect(0, y, W, Math.min(h, 14));
  g.fillStyle = '#a89a84';
  for (let x = 0; x < W; x += 16) g.fillRect(x, y + 6, 15, 1);
  if (h <= 14) return;
  const sea = g.createLinearGradient(0, y + 14, 0, y + h);
  sea.addColorStop(0, night > 0.5 ? '#1d3a5c' : '#3b8fc0');
  sea.addColorStop(1, night > 0.5 ? '#0f2238' : '#1f5f94');
  g.fillStyle = sea; g.fillRect(0, y + 14, W, h - 14);
  g.fillStyle = 'rgba(255, 255, 255, 0.35)'; g.fillRect(0, y + 14, W, 1);
}

function paintGround(g) {
  g.fillStyle = '#c7b49a'; g.fillRect(0, 108, W, H - 108);
  const r = rng(7);
  for (let y = 112; y < H; y += 6) {
    for (let x = (y / 6) % 2 ? -4 : 0; x < W; x += 9) {
      const shade = r();
      g.fillStyle = shade < 0.33 ? '#bba68a' : shade < 0.66 ? '#cdbca3' : '#d6c6ad';
      g.fillRect(x + 1, y + 1, 7, 4);
    }
  }
  g.fillStyle = 'rgba(80, 60, 40, 0.12)'; g.fillRect(0, 112, W, 4);
  g.fillStyle = '#9d8f7c'; g.fillRect(0, H - 10, W, 10);
  g.fillStyle = '#b3a590'; g.fillRect(0, H - 10, W, 2);
  for (let x = 30; x < W; x += 60) {
    g.fillStyle = '#b4583a'; g.fillRect(x, H - 16, 10, 8);
    g.fillStyle = '#4c8a43'; g.fillRect(x - 1, H - 20, 12, 5);
    g.fillStyle = '#f2c94c'; g.fillRect(x + 2, H - 21, 2, 2); g.fillRect(x + 7, H - 20, 2, 2);
  }
}

function facade(g, x, w, wall, trim) {
  g.fillStyle = '#9c4a33'; g.fillRect(x, 0, w, 8);
  g.fillStyle = '#b85c40';
  for (let i = x; i < x + w; i += 6) g.fillRect(i, 2, 4, 3);
  g.fillStyle = wall; g.fillRect(x, 8, w, 104);
  g.fillStyle = trim; g.fillRect(x, 8, w, 2); g.fillRect(x, 64, w, 2);
}

function windowWithShutters(g, x, y, lit) {
  g.fillStyle = '#3a6b54'; g.fillRect(x - 5, y, 5, 18); g.fillRect(x + 14, y, 5, 18);
  g.fillStyle = lit ? '#ffd98a' : '#53708a'; g.fillRect(x, y, 14, 18);
  g.fillStyle = '#f1ead9'; g.fillRect(x + 6, y, 2, 18); g.fillRect(x, y + 8, 14, 2);
  g.fillStyle = '#7a4a2a'; g.fillRect(x - 2, y + 18, 18, 3);
  g.fillStyle = '#e8506a'; g.fillRect(x, y + 15, 3, 3); g.fillRect(x + 6, y + 14, 3, 3);
  g.fillStyle = '#f2c94c'; g.fillRect(x + 11, y + 15, 3, 3);
}

function plaque(g, cx, y, text, bg, fg) {
  g.font = 'bold 8px "Pixelify Sans", monospace';
  const w = Math.ceil(g.measureText(text).width) + 10;
  g.fillStyle = bg; g.fillRect(Math.round(cx - w / 2), y, w, 12);
  g.fillStyle = fg; g.fillText(text, Math.round(cx - w / 2) + 5, y + 9);
}

function paintCafe(g, sign, night) {
  facade(g, 0, 160, '#e3ae63', '#c8904a');
  for (const x of [22, 62, 102, 132]) windowWithShutters(g, x, 32, night > 0.3);
  plaque(g, 80, 14, sign, '#5a2f1f', '#ffe9a8');
  for (let i = 0; i < 18; i++) { g.fillStyle = i % 2 ? '#f4efe4' : '#c7412f'; g.fillRect(8 + i * 8, 68, 8, 10); }
  g.fillStyle = '#9c2f22'; for (let i = 0; i < 18; i++) g.fillRect(8 + i * 8 + 2, 78, 4, 2);
  g.fillStyle = night > 0.3 ? '#ffd98a' : '#6c8aa3'; g.fillRect(16, 84, 40, 22);
  g.fillStyle = '#5a2f1f'; g.fillRect(64, 82, 18, 30);
  g.fillStyle = '#d9a441'; g.fillRect(78, 96, 2, 3);
  g.fillStyle = night > 0.3 ? '#ffd98a' : '#6c8aa3'; g.fillRect(90, 84, 60, 22);
  g.fillStyle = '#f1ead9'; g.fillRect(16, 94, 40, 1); g.fillRect(90, 94, 60, 1);
}

function paintShop(g, sign, night) {
  facade(g, 160, 156, '#d98f7b', '#bf745f');
  for (const x of [180, 216, 252, 288]) windowWithShutters(g, x, 32, night > 0.3);
  plaque(g, 238, 14, sign, '#28406b', '#f4efe4');
  g.fillStyle = '#6e3b2e'; g.fillRect(178, 74, 84, 38);
  g.fillStyle = night > 0.3 ? '#f6deb0' : '#cfe3ea'; g.fillRect(181, 77, 78, 32);
  g.fillStyle = '#3c6fb0'; g.fillRect(188, 92, 30, 9); g.fillRect(188, 86, 30, 6); g.fillRect(186, 88, 4, 13); g.fillRect(216, 88, 4, 13);
  g.fillStyle = '#4f9a5a'; g.fillRect(226, 92, 28, 9); g.fillRect(226, 86, 28, 6); g.fillRect(224, 88, 4, 13); g.fillRect(252, 88, 4, 13);
  g.fillStyle = '#f2c94c'; g.fillRect(194, 79, 14, 2); g.fillRect(236, 79, 14, 2);
  g.fillStyle = '#6e3b2e'; g.fillRect(274, 78, 22, 34);
  g.fillStyle = '#a9cbd6'; g.fillRect(278, 82, 14, 14);
  g.fillStyle = '#d9a441'; g.fillRect(290, 98, 2, 3);
}

function paintStation(g, sign, night) {
  facade(g, 316, 164, '#ece0b6', '#cdbf8f');
  g.fillStyle = '#f7f1dc'; g.beginPath(); g.arc(400, 22, 12, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2d2f36'; g.beginPath(); g.arc(400, 22, 12, 0, Math.PI * 2); g.lineWidth = 2; g.strokeStyle = '#2d2f36'; g.stroke();
  const now = new Date(), h = (now.getHours() % 12) / 12 * Math.PI * 2, m = now.getMinutes() / 60 * Math.PI * 2;
  g.lineWidth = 2; g.beginPath(); g.moveTo(400, 22); g.lineTo(400 + Math.sin(h) * 6, 22 - Math.cos(h) * 6); g.stroke();
  g.lineWidth = 1; g.beginPath(); g.moveTo(400, 22); g.lineTo(400 + Math.sin(m) * 9, 22 - Math.cos(m) * 9); g.stroke();
  plaque(g, 400, 40, sign, '#1f3b2f', '#f4efe4');
  for (const x of [330, 456]) windowWithShutters(g, x, 32, night > 0.3);
  g.fillStyle = '#8a7b5c'; g.fillRect(380, 70, 44, 42);
  g.fillStyle = '#2f3440'; g.beginPath(); g.arc(402, 84, 18, Math.PI, 0); g.fill(); g.fillRect(384, 84, 36, 28);
  g.fillStyle = night > 0.3 ? '#ffd98a' : '#46536a'; g.fillRect(388, 88, 28, 24);
  g.fillStyle = '#6b6f7a'; for (let i = 0; i < 4; i++) g.fillRect(392 + i * 7, 88, 1, 24);
  g.fillStyle = '#8a7b5c'; g.fillRect(338, 76, 30, 26);
  g.fillStyle = night > 0.3 ? '#ffe7b0' : '#d8e6ea'; g.fillRect(341, 79, 24, 14);
  g.fillStyle = '#4a4f5c'; for (let i = 0; i < 5; i++) g.fillRect(343 + i * 5, 79, 1, 14);
  g.fillStyle = '#5b4a33'; g.fillRect(336, 102, 34, 4);
  g.fillStyle = '#f4efe4'; g.fillRect(346, 70, 14, 5);
  g.fillStyle = '#28406b'; g.fillRect(348, 71, 10, 3);
}

function paintTables(g) {
  for (const x of [29, 67]) {
    g.fillStyle = 'rgba(40, 30, 20, 0.25)'; ellipse(g, x, 134, 12, 3);
    g.fillStyle = '#7a4a2a'; g.fillRect(x - 10, 124, 4, 10); g.fillRect(x + 7, 124, 4, 10);
    g.fillStyle = '#3d3d44'; g.fillRect(x - 1, 124, 2, 10);
    g.fillStyle = '#f4efe4'; ellipse(g, x, 123, 9, 3);
    g.fillStyle = '#ffffff'; g.fillRect(x - 2, 119, 4, 3);
  }
}

function paintBicycle(g) {
  g.strokeStyle = '#2d2f36'; g.lineWidth = 1;
  for (const x of [444, 464]) { g.beginPath(); g.arc(x, 126, 5, 0, Math.PI * 2); g.stroke(); }
  g.strokeStyle = '#2f8fb3'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(444, 126); g.lineTo(452, 118); g.lineTo(462, 118); g.lineTo(464, 126); g.moveTo(452, 118); g.lineTo(455, 126); g.stroke();
  g.fillStyle = '#2d2f36'; g.fillRect(450, 115, 5, 2); g.fillRect(461, 114, 3, 4);
  g.fillStyle = '#c7412f'; g.fillRect(458, 120, 8, 4);
}

/** A 12x22 pixel person standing on (x, y). */
export function drawPerson(g, x, y, look, frame, dir, moving) {
  x = Math.round(x); y = Math.round(y);
  g.fillStyle = 'rgba(40, 30, 20, 0.28)'; ellipse(g, x, y, 6, 2);
  const step = moving ? Math.floor(frame) % 2 : 0;
  g.fillStyle = look.legs;
  g.fillRect(x - 3, y - 6, 2, 6 - step); g.fillRect(x + 1, y - 6, 2, 6 - (1 - step) * (moving ? 1 : 0));
  g.fillStyle = '#2a2420'; g.fillRect(x - 3, y - 1 - step, 2, 1); g.fillRect(x + 1, y - 1, 2, 1);
  g.fillStyle = look.shirt; g.fillRect(x - 4, y - 14, 8, 8);
  g.fillRect(x - 5, y - 13, 1, 5); g.fillRect(x + 4, y - 13, 1, 5);
  if (look.apron) { g.fillStyle = look.apron; g.fillRect(x - 3, y - 11, 6, 6); }
  g.fillStyle = look.skin; g.fillRect(x - 5, y - 8, 1, 2); g.fillRect(x + 4, y - 8, 1, 2);
  g.fillRect(x - 3, y - 20, 6, 6);
  g.fillStyle = look.hair; g.fillRect(x - 3, y - 21, 6, 2); g.fillRect(dir > 0 ? x - 3 : x + 2, y - 20, 1, 3);
  if (look.bun) g.fillRect(dir > 0 ? x - 5 : x + 3, y - 22, 3, 3);
  if (look.cap) { g.fillStyle = look.cap; g.fillRect(x - 4, y - 22, 8, 2); g.fillRect(dir > 0 ? x + 2 : x - 6, y - 21, 4, 1); }
  g.fillStyle = '#1e1e24'; g.fillRect(dir > 0 ? x + 1 : x - 2, y - 18, 1, 1);
}
