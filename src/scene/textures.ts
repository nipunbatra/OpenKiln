import * as THREE from 'three';

/** Small deterministic generator so scenes look the same on every load. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function toTexture(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Tileable value noise, 0 to 1. */
function noiseField(size: number, cells: number, seed: number): Float32Array {
  const r = rng(seed), g = Array.from({ length: cells * cells }, () => r());
  const out = new Float32Array(size * size);
  const sm = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const fy = y / size * cells, y0 = Math.floor(fy), ty = sm(fy - y0);
    for (let x = 0; x < size; x++) {
      const fx = x / size * cells, x0 = Math.floor(fx), tx = sm(fx - x0);
      const at = (i: number, j: number) => g[(j % cells) * cells + (i % cells)];
      out[y * size + x] = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty)
        + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
    }
  }
  return out;
}

function fbm(size: number, base: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = noiseField(size, Math.min(size, base * 2 ** o), seed + o * 17);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    total += amp; amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

type RGB = [number, number, number];

function mottled(size: number, a: RGB, b: RGB, grain: number, seed: number, base = 6): HTMLCanvasElement {
  const [c, g] = canvas(size, size);
  const img = g.createImageData(size, size), n = fbm(size, base, 5, seed), r = rng(seed + 99);
  for (let i = 0; i < n.length; i++) {
    const t = Math.min(1, Math.max(0, (n[i] - 0.25) * 2));
    const k = (r() - 0.5) * grain;
    for (let j = 0; j < 3; j++) img.data[i * 4 + j] = a[j] + (b[j] - a[j]) * t + k;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Running-bond masonry; one repeat covers 1.83 × 0.914 m. */
export function brickWall(tone: RGB = [150, 94, 74], mortar: RGB = [146, 126, 108], seed = 3): THREE.CanvasTexture {
  const W = 1024, H = 512, [c, g] = canvas(W, H), r = rng(seed);
  g.fillStyle = `rgb(${mortar.join(',')})`; g.fillRect(0, 0, W, H);
  const rows = 12, cols = 8, bh = H / rows, bw = W / cols;
  for (let y = 0; y < rows; y++) for (let x = -1; x <= cols; x++) {
    const off = y % 2 ? bw / 2 : 0;
    const key = ((x + cols) % cols) + y * 31;
    const rr = rng(key * 7919 + seed), k = 0.88 + rr() * 0.22, d = rr() < 0.08 ? 0.78 : 1;
    g.fillStyle = `rgb(${tone.map((v) => Math.round(v * k * d)).join(',')})`;
    g.fillRect(x * bw + off + 2.5, y * bh + 2.5, bw - 5, bh - 5);
  }
  const img = g.getImageData(0, 0, W, H), n = fbm(512, 8, 5, seed + 5);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, k = 0.72 + n[(y % 512) * 512 + (x >> 1)] * 0.55 + (r() - 0.5) * 0.08;
    for (let j = 0; j < 3; j++) img.data[i + j] *= k;
  }
  g.putImageData(img, 0, 0);
  return toTexture(c);
}

export const soil = () => toTexture(mottled(512, [158, 140, 118], [190, 172, 148], 20, 11));
export const ash = () => toTexture(mottled(512, [142, 120, 104], [186, 163, 142], 26, 21, 8));
export const clay = () => toTexture(mottled(512, [120, 100, 78], [152, 130, 102], 18, 31));
export const concrete = () => toTexture(mottled(256, [150, 146, 138], [178, 174, 166], 14, 41));

/** Satellite-like ground: field parcels, tracks and a bare, reddish kiln yard. */
export function landscape(size: number, extent: number, yard: { x: number; z: number; c: number }): THREE.CanvasTexture {
  const [c, g] = canvas(size, size), r = rng(77), k = size / extent;
  const px = (v: number) => (v + extent / 2) * k;
  g.fillStyle = '#93895c'; g.fillRect(0, 0, size, size);
  const crops: RGB[] = [[92, 108, 60], [110, 122, 68], [134, 134, 82], [158, 142, 102], [86, 100, 58], [150, 131, 98], [118, 130, 74], [166, 150, 104], [98, 112, 66], [142, 122, 94], [128, 118, 84]];
  // Strip parcels, typical of the Indo-Gangetic plain
  let z = -extent / 2;
  while (z < extent / 2) {
    const d = 18 + r() * 30;
    let x = -extent / 2 - r() * 30;
    while (x < extent / 2) {
      const w = 13 + r() * 36, col = crops[Math.floor(r() * crops.length)], j = 0.9 + r() * 0.2;
      g.fillStyle = `rgb(${col.map((v) => Math.round(v * j)).join(',')})`;
      g.fillRect(px(x) + 1, px(z) + 1, w * k - 2, d * k - 2);
      g.strokeStyle = 'rgba(40,50,20,0.13)'; g.lineWidth = 1;
      const along = r() > 0.5, step = 1.6 + r() * 1.6;
      g.beginPath();
      if (along) for (let q = z + 1; q < z + d; q += step) { g.moveTo(px(x), px(q)); g.lineTo(px(x + w), px(q)); }
      else for (let q = x + 1; q < x + w; q += step) { g.moveTo(px(q), px(z)); g.lineTo(px(q), px(z + d)); }
      g.stroke();
      if (r() < 0.45) { // bund with scrub
        g.fillStyle = `rgba(70,78,40,${0.35 + r() * 0.3})`;
        for (let q = 0; q < w; q += 0.8 + r() * 2.4) { g.beginPath(); g.arc(px(x + q), px(z + d + 0.7 * r()), (0.4 + r() * 0.8) * k, 0, 6.3); g.fill(); }
      }
      x += w + 1.2;
    }
    z += d + 1.4;
  }
  // Bare yard with an irregular edge
  const cx = px(0), cz = px(yard.c);
  const blob = (rx: number, rz: number, fill: string, wob: number, seed: number) => {
    const q = rng(seed), ph = Array.from({ length: 5 }, () => q() * 6.28);
    g.fillStyle = fill; g.beginPath();
    for (let i = 0; i <= 160; i++) {
      const a = i / 160 * Math.PI * 2;
      const n = 1 + wob * (Math.sin(a * 3 + ph[0]) * 0.5 + Math.sin(a * 5 + ph[1]) * 0.35 + Math.sin(a * 9 + ph[2]) * 0.2);
      const e = 1 / Math.pow(Math.abs(Math.cos(a)) ** 3.4 + Math.abs(Math.sin(a)) ** 3.4, 1 / 3.4);
      g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rx * n * e * k, cz + Math.sin(a) * rz * n * e * k);
    }
    g.fill();
  };
  g.filter = `blur(${2.2 * k}px)`;
  blob(yard.x + 9, yard.z + 9, '#a89a80', 0.05, 5);
  g.filter = `blur(${1.2 * k}px)`;
  blob(yard.x, yard.z, '#b5a58a', 0.05, 5);
  g.filter = `blur(${5 * k}px)`;
  blob(yard.x * 0.62, yard.z * 0.52, 'rgba(160,122,98,0.5)', 0.08, 9);
  g.filter = 'none';
  // Tracks
  const track = (pts: [number, number][], w: number, col: string) => {
    g.strokeStyle = col; g.lineWidth = w * k; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](px(x), px(y))); g.stroke();
  };
  const roadZ = yard.z + yard.c + 22;
  track([[-extent / 2, roadZ + 14], [-120, roadZ + 6], [0, roadZ], [140, roadZ - 5], [extent / 2, roadZ + 9]], 8, '#a2916f');
  track([[-extent / 2, roadZ + 14], [-120, roadZ + 6], [0, roadZ], [140, roadZ - 5], [extent / 2, roadZ + 9]], 5.4, '#b9a886');
  track([[14, roadZ], [16, roadZ - 24]], 6, '#bfae94');
  const img = g.getImageData(0, 0, size, size), n = fbm(1024, 10, 6, 123), m = size / 1024;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const v = 0.78 + n[Math.floor(y / m) * 1024 + Math.floor(x / m)] * 0.42 + (r() - 0.5) * 0.07;
    img.data[i] *= v; img.data[i + 1] *= v; img.data[i + 2] *= v;
  }
  g.putImageData(img, 0, 0);
  return toTexture(c, false);
}

/** Temperature scale. One perceptual ramp is shared by the 3D view, charts and legend. */
export const HEAT_STOPS: [number, RGB][] = [
  [0, [38, 44, 70]], [0.12, [66, 52, 104]], [0.28, [122, 44, 112]], [0.45, [186, 54, 84]],
  [0.62, [230, 92, 48]], [0.8, [250, 158, 40]], [1, [253, 236, 150]],
];
export const HEAT_MAX = 1100;

export function heatColor(T: number): RGB {
  const t = Math.min(1, Math.max(0, T / HEAT_MAX));
  let i = 1;
  while (i < HEAT_STOPS.length - 1 && HEAT_STOPS[i][0] < t) i++;
  const [t0, a] = HEAT_STOPS[i - 1], [t1, b] = HEAT_STOPS[i], f = (t - t0) / (t1 - t0);
  return [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * f) as RGB;
}

export function heatLut(): THREE.DataTexture {
  const data = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const c = heatColor(i / 255 * HEAT_MAX);
    data.set([c[0], c[1], c[2], 255], i * 4);
  }
  const t = new THREE.DataTexture(data, 256, 1, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Soft round sprite for smoke and flow markers. */
export function sprite(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64), q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.4, 'rgba(255,255,255,0.55)'); q.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = q; g.fillRect(0, 0, 64, 64);
  return toTexture(c, false);
}

let noise: THREE.DataTexture | undefined;
/** Tileable noise lookup: R is layered noise, G is a single smooth octave. One repeat spans 16 cells. */
export function noiseTexture(): THREE.DataTexture {
  if (noise) return noise;
  const n = 512, soft = noiseField(n, 16, 301), a = noiseField(n, 43, 302), b = noiseField(n, 110, 303), data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) data.set([(soft[i] * 0.55 + a[i] * 0.3 + b[i] * 0.15) * 255, soft[i] * 255, a[i] * 255, 255], i * 4);
  noise = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter; noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}
