/** Meshes swept along the kiln circuit. */
import * as THREE from 'three';
import type { Layout } from '../sim/layout';

export interface ProfilePoint {
  /** Fraction across the trench, 0 inner to 1 outer. */
  r: number;
  /** Extra offset along the outward direction, m. */
  off?: number;
  y: number;
}

export function outward(layout: Layout, s: number): [number, number] {
  const e = 0.05;
  // Normal to the outer edge, so corners keep a constant wall thickness.
  const [ax, az] = layout.point(s - e, 1), [bx, bz] = layout.point(s + e, 1);
  const tx = bx - ax, tz = bz - az, l = Math.hypot(tx, tz) || 1;
  return [-tz / l, tx / l];
}

/** Sample positions along the circuit: sparse on legs, dense in curves. */
export function stations(layout: Layout, from = 0, to = layout.L): number[] {
  const out: number[] = [];
  for (const seg of layout.segments) {
    const step = seg.kind === 'leg' || seg.kind === 'gali' ? 0.9144 : 0.55;
    const n = Math.max(2, Math.ceil(seg.length / step));
    for (let i = 0; i < n; i++) out.push(seg.s0 + seg.length * i / n);
  }
  out.push(layout.L);
  return out.filter((s) => s >= from - 1e-6 && s <= to + 1e-6);
}

export function place(layout: Layout, s: number, p: ProfilePoint): [number, number, number] {
  const [x, z] = layout.point(s, p.r);
  if (!p.off) return [x, p.y, z];
  const [nx, nz] = outward(layout, s);
  const k = p.r < 0.5 ? -1 : 1;
  return [x + nx * p.off * k, p.y, z + nz * p.off * k];
}

/**
 * Sweep an open profile. `uvScale` is metres per texture repeat. Vertices are
 * duplicated between profile segments so that edges stay crisp.
 */
export function sweep(layout: Layout, profile: ProfilePoint[], uvScale: [number, number], gap?: (s: number) => boolean, shape?: (x: number, z: number, p: ProfilePoint) => number): THREE.BufferGeometry {
  const ss = stations(layout);
  const pos: number[] = [], uv: number[] = [], as: number[] = [], idx: number[] = [];
  let v0 = 0;
  for (let j = 0; j < profile.length - 1; j++) {
    const base = pos.length / 3;
    const p0 = place(layout, 0, profile[j]), p1 = place(layout, 0, profile[j + 1]);
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    ss.forEach((s) => {
      const q = Math.min(s, layout.L - 1e-6);
      for (const p of [profile[j], profile[j + 1]]) {
        const [x, y, z] = place(layout, q, p);
        pos.push(x, y + (shape?.(x, z, p) ?? 0), z);
      }
      uv.push(s / uvScale[0], v0 / uvScale[1], s / uvScale[0], (v0 + len) / uvScale[1]);
      as.push(q, q);
    });
    for (let i = 0; i < ss.length - 1; i++) {
      if (gap?.((ss[i] + ss[i + 1]) / 2)) continue;
      const a = base + i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    v0 += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(as, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (shape) smoothSeams(g, ss.length);
  return g;
}

/** Average normals across the shared rows of a displaced surface. */
function smoothSeams(g: THREE.BufferGeometry, n: number): void {
  const N = g.attributes.normal, rows = N.count / (2 * n), v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let j = 0; j + 1 < rows; j++) for (let i = 0; i < n; i++) {
    const a = (j * n + i) * 2 + 1, b = ((j + 1) * n + i) * 2;
    v.fromBufferAttribute(N, a); w.fromBufferAttribute(N, b);
    if (v.dot(w) < 0.55) continue;
    v.add(w).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z);
  }
}

/** Vertical sheet across the trench at s. */
export function crossSheet(layout: Layout, s: number, y0: number, y1: number): THREE.BufferGeometry {
  const [ax, az] = layout.point(s, 0.004), [bx, bz] = layout.point(s, 0.996);
  const g = new THREE.BufferGeometry(), n = 14, pos: number[] = [], idx: number[] = [], uv: number[] = [];
  const l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l, nz = (bx - ax) / l;
  for (let i = 0; i <= n; i++) {
    const t = i / n, w = Math.sin(t * 34) * 0.05;
    pos.push(ax + (bx - ax) * t + nx * w, y0, az + (bz - az) * t + nz * w, ax + (bx - ax) * t - nx * w, y1, az + (bz - az) * t - nz * w);
    uv.push(t * 4, 0, t * 4, 1);
    if (i < n) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
