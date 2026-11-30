// A 3D model drawn as text. Three.js renders the model into a tiny image, one
// pixel per character, and each pixel is written as a character from the same
// ramp as the ASCII covers (dark = dense ink, light = sparse), with the same
// bold font overlapping on a tight grid (ascii-canvas.ts).
// It turns by itself, follows a horizontal drag, and the page's scroll gives
// it a push.

import {
  AmbientLight,
  Box3,
  DirectionalLight,
  Group,
  MeshLambertMaterial,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type Material,
  type Mesh,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RAMPS } from './ramps';

// Draco decoder copied from three/examples/jsm/libs/draco/gltf (same three version).
const DRACO = `${import.meta.env.BASE_URL}draco/`;
const FONT_RATIO = 1.6; // as in ascii-canvas.ts
const SPIN = 0.22; // radians per second on its own
// Each character looks at SS×SS rendered pixels and leans to the darkest of
// them, so thin dark lines (eyes, mouth) survive the shrink.
const SS = 3;
const DETAIL = 2.8; // how hard local contrast is pushed

const clampTilt = (t: number) => Math.max(-1.3, Math.min(1.3, t));

export type AsciiModelOptions = {
  src: string;
  accent: string;
  ink?: string;
  charset?: string;
  /** Characters per row; rows follow the canvas' shape. */
  columns?: number;
  /** Turn around the vertical axis at the start, in degrees. */
  yaw?: number;
  /** Look from a bit above, in degrees. */
  pitch?: number;
};

export class AsciiModel {
  private ctx: CanvasRenderingContext2D;
  private renderer = new WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: false });
  private target: WebGLRenderTarget | null = null;
  private pixels = new Uint8Array(0);
  private cells = new Float32Array(0); // tone per character, -1 where empty
  private reds = new Uint8Array(0);
  private blur = new Float32Array(0);
  private lo = 0.2; // tonal range of the object, eased frame to frame
  private hi = 0.95;
  private scene = new Scene();
  private camera = new PerspectiveCamera(30, 1, 0.01, 100);
  private pivot = new Group();
  private ramp: string[];
  private cols = 0;
  private rows = 0;
  private cssW = 0;
  private cssH = 0;
  private yaw: number;
  private velocity = 0; // from drag and scroll, fades out
  private tilt = 0; // turn around the horizontal axis
  private tiltVelocity = 0;
  private touched = -1e9; // last time someone moved it
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private lastScroll = window.scrollY;
  private visible = false;
  private raf = 0;
  private last = 0;
  private drawn = 0;
  private loaded = false;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private canvas: HTMLCanvasElement, private opts: AsciiModelOptions) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d canvas unavailable');
    this.ctx = ctx;
    this.ramp = RAMPS[opts.charset ?? 'default'] ?? RAMPS.default;
    this.yaw = ((opts.yaw ?? -20) * Math.PI) / 180;

    this.renderer.setClearColor(0xffffff, 0);
    this.scene.add(new AmbientLight(0xffffff, 1.5));
    const key = new DirectionalLight(0xffffff, 0.9);
    key.position.set(-2, 3, 4);
    this.scene.add(key);
    this.scene.add(this.pivot);

    this.listen();
    this.resize();
    this.load();
  }

  private async load() {
    const draco = new DRACOLoader().setDecoderPath(DRACO);
    const loader = new GLTFLoader().setDRACOLoader(draco);
    const gltf = await loader.loadAsync(this.opts.src);
    const model = gltf.scene;
    // Lambert keeps the scan's colours and lets the light show the shape as it turns.
    model.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const old = m.material as Material & { map?: MeshLambertMaterial['map'] };
      // models painted with vertex colours (no texture) keep them
      m.material = new MeshLambertMaterial({ map: old.map ?? null, vertexColors: !!m.geometry.attributes.color });
      old.dispose();
    });
    // centre it and fit it to the frame
    const box = new Box3().setFromObject(model);
    const size = box.getSize(new Vector3());
    model.position.sub(box.getCenter(new Vector3()));
    this.pivot.add(model);
    // tall enough for its height, wide enough for any side it turns to
    const across = Math.hypot(size.x, size.z);
    // a wide group (more than one object) needs its real reach from the axis
    let reach = 0;
    model.updateMatrixWorld(true);
    const v = new Vector3();
    model.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 7) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        reach = Math.max(reach, Math.hypot(v.x, v.z));
      }
    });
    // (a single figure like the maneki keeps the snug 0.8 fit)
    const width = reach * 2 > across * 0.85 ? reach * 2 : across * 0.8;
    const half = Math.max(size.y, width / this.camera.aspect) / 2;
    const pitch = ((this.opts.pitch ?? 10) * Math.PI) / 180;
    const dist = (half / Math.tan((this.camera.fov * Math.PI) / 360)) * 1.08;
    this.camera.position.set(0, Math.sin(pitch) * dist, Math.cos(pitch) * dist);
    this.camera.lookAt(0, 0, 0);
    this.camera.near = dist / 50;
    this.camera.far = dist * 4;
    this.camera.updateProjectionMatrix();
    draco.dispose();
    this.loaded = true;
    this.canvas.dataset.ready = '';
    this.kick();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.floor(r.width), h = Math.floor(r.height);
    if (!w || !h || (w === this.cssW && h === this.cssH)) return;
    this.cssW = w;
    this.cssH = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.cols = this.opts.columns ?? 150; // as the index canvas
    this.rows = Math.round((this.cols * h) / w);
    this.target?.dispose();
    this.target = new WebGLRenderTarget(this.cols * SS, this.rows * SS);
    this.target.texture.colorSpace = SRGBColorSpace; // read back what the eye would see
    this.pixels = new Uint8Array(this.cols * this.rows * SS * SS * 4);
    this.cells = new Float32Array(this.cols * this.rows);
    this.reds = new Uint8Array(this.cols * this.rows);
    this.renderer.setSize(this.cols * SS, this.rows * SS, false);
    this.camera.aspect = this.cols / this.rows;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private listen() {
    const c = this.canvas;
    c.style.touchAction = 'none'; // a finger on the model turns it, every way
    c.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.yaw += (dx / this.cssW) * Math.PI * 1.6;
      this.velocity = (dx / this.cssW) * 60;
      this.tilt = clampTilt(this.tilt + (dy / this.cssH) * Math.PI * 1.6);
      this.tiltVelocity = (dy / this.cssH) * 60;
      this.touched = performance.now();
      this.kick();
    });
    const up = () => (this.dragging = false);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);

    window.addEventListener('scroll', () => {
      const dy = window.scrollY - this.lastScroll;
      this.lastScroll = window.scrollY;
      if (!this.visible) return;
      this.velocity = Math.max(-2, Math.min(2, this.velocity + dy * 0.004));
      this.kick();
    }, { passive: true });

    new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      if (this.visible) this.kick();
    }).observe(c);
    new ResizeObserver(() => this.resize()).observe(c);
  }

  private kick() {
    if (this.raf || !this.visible || !this.loaded) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.dragging) {
      this.yaw += (this.reducedMotion ? 0 : SPIN * dt) + this.velocity * dt;
      this.velocity *= Math.exp(-dt * 2.5);
      this.tilt = clampTilt(this.tilt + this.tiltVelocity * dt);
      this.tiltVelocity *= Math.exp(-dt * 2.5);
      // left alone, it rocks slowly forward and back on its own
      if (!this.reducedMotion && now - this.touched > 2500) {
        const rock = Math.sin(now / 1000 * 0.45) * 0.35;
        this.tilt += (rock - this.tilt) * Math.min(1, dt * 0.6);
      }
    }
    // text redraws at most ~30 times a second: smooth enough, half the work
    if (now - this.drawn >= 30) {
      this.drawn = now;
      this.draw();
    }
    const moving = !this.reducedMotion || Math.abs(this.velocity) + Math.abs(this.tiltVelocity) > 0.01 || this.dragging;
    if (this.visible && moving) this.raf = requestAnimationFrame(this.frame);
  };

  private draw() {
    if (!this.loaded || !this.target) return;
    const { cols, rows, cells, reds } = this;
    const W = cols * SS, H = rows * SS;
    this.pivot.rotation.set(this.tilt, this.yaw, 0); // yaw first, then the tilt towards the viewer
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.readRenderTargetPixels(this.target, 0, 0, W, H, this.pixels);
    this.renderer.setRenderTarget(null);

    // shrink to one tone per character
    const px = this.pixels;
    const hist = new Uint32Array(64);
    let count = 0;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        let sum = 0, min = 1, n = 0, red = 0;
        for (let sy = 0; sy < SS; sy++) {
          const row = (H - 1 - (y * SS + sy)) * W; // the image comes out upside down
          for (let sx = 0; sx < SS; sx++) {
            const i = (row + x * SS + sx) * 4;
            if (px[i + 3] < 128) continue;
            const r = px[i], g = px[i + 1], b = px[i + 2];
            const v = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            sum += v; n++;
            if (v < min) min = v;
            if (r > 90 && r > g * 1.9 && r > b * 1.6) red++;
          }
        }
        const k = y * cols + x;
        if (n * 2 < SS * SS) { cells[k] = -1; continue; } // mostly nothing there
        const v = (sum / n) * 0.45 + min * 0.55;
        cells[k] = v;
        reds[k] = red * 2 > n ? 1 : 0;
        hist[Math.min(63, Math.floor(v * 64))]++;
        count++;
      }
    }
    if (!count) return this.ctx.clearRect(0, 0, this.cssW, this.cssH);

    // stretch the object's own range over the whole ramp, so a white figure
    // under soft light still gets dense characters in its features
    const pick = (q: number) => {
      let acc = 0;
      for (let i = 0; i < 64; i++) if ((acc += hist[i]) >= q * count) return i / 64;
      return 1;
    };
    this.lo += (pick(0.03) - this.lo) * 0.2;
    this.hi += (pick(0.97) + 1 / 64 - this.hi) * 0.2;
    const span = Math.max(0.1, this.hi - this.lo);

    // local contrast: each tone is pushed away from its neighbourhood, so the
    // eyes, mouth and whiskers stand out from the white face around them
    const blur = this.blur.length === cells.length ? this.blur : (this.blur = new Float32Array(cells.length));
    const R = 2;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const k = y * cols + x;
        if (cells[k] < 0) continue;
        let sum = 0, n = 0;
        for (let yy = Math.max(0, y - R); yy <= Math.min(rows - 1, y + R); yy++) {
          for (let xx = Math.max(0, x - R); xx <= Math.min(cols - 1, x + R); xx++) {
            const v = cells[yy * cols + xx];
            if (v >= 0) { sum += v; n++; }
          }
        }
        blur[k] = sum / n;
      }
    }

    const { ctx, ramp } = this;
    const last = ramp.findIndex((c) => c === ' ') - 1; // lightest character that still shows
    const cw = this.cssW / cols, ch = this.cssH / rows;
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    ctx.font = `bold ${(ch * FONT_RATIO).toFixed(2)}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
    ctx.textBaseline = 'alphabetic';
    const ink = this.opts.ink ?? '#111';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const k = y * cols + x;
        if (cells[k] < 0) continue;
        const v = cells[k] + (cells[k] - blur[k]) * DETAIL;
        const t = Math.min(1, Math.max(0, (v - this.lo) / span)) ** 0.8; // lean to the light end: the figure stays pale, its lines read
        // red parts of the object (cushion, collar, ears) take the accent
        ctx.fillStyle = reds[k] ? this.opts.accent : ink;
        ctx.fillText(ramp[Math.min(last, Math.floor(t * (last + 1)))], x * cw, (y + 1) * ch);
      }
    }
  }
}
