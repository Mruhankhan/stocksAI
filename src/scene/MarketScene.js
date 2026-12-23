
import * as THREE from 'three';
import { seededRandom } from '../charts/math.js';

export class MarketScene {
  constructor(canvas, { onStateChange, onError } = {}) {
    this.canvas = canvas;
    this.onStateChange = onStateChange;
    this.onError = onError;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.paused = this.reducedMotion.matches;
    this.visible = true;
    this.pointer = new THREE.Vector2();
    this.resources = new Set();
    this.listeners = [];
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      this.renderer.setClearColor(0x000000, 0);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);
      this.camera.position.set(8, 6, 16);
      this.camera.lookAt(0, 0.2, 0);
      this.root = new THREE.Group();
      this.scene.add(this.root);
      this.build();
      this.bindEvents();
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas.parentElement);
      this.visibilityObserver = new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        this.syncLoop();
      });
      this.visibilityObserver.observe(canvas);
      this.resize();
      this.syncLoop();
    } catch (error) {
      this.destroy();
      this.onError?.(error);
    }
  }

  track(resource) { this.resources.add(resource); return resource; }

  build() {
    const random = seededRandom(78);
    this.root.rotation.set(-0.08, -0.24, -0.07);
    const ambient = new THREE.HemisphereLight(0xaacfee, 0x0c1b36, 2.6);
    const key = new THREE.DirectionalLight(0x91d5ef, 3);
    key.position.set(-4, 8, 8);
    const rim = new THREE.DirectionalLight(0x4074ca, 2);
    rim.position.set(6, 1, -6);
    this.scene.add(ambient, key, rim);
    this.candleGroups = [];
    for (let index = 0; index < 26; index += 1) {
      const x = (index - 12.5) * 0.48;
      const height = 0.4 + random() * 1.8;
      const y = Math.sin(index * 0.38) * 0.9 + Math.cos(index * 0.2) * 0.5;
      const positive = random() > 0.35;
      const material = this.track(new THREE.MeshStandardMaterial({ color: positive ? 0x61c8bd : 0x558dc3, metalness: 0.35, roughness: 0.24, transparent: true, opacity: 0.85 }));
      const body = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.23, height, 0.26)), material);
      body.position.set(x, y, (random() - 0.5) * 2);
      const wick = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.022, height + 0.45, 0.022)), material);
      wick.position.copy(body.position);
      this.root.add(body, wick);
      this.candleGroups.push({ body, wick, y, offset: random() * 4 });
    }
    const curve = new THREE.CatmullRomCurve3(this.candleGroups.map(({ body }) => new THREE.Vector3(body.position.x, body.position.y + 0.9, body.position.z + 0.1)));
    const line = new THREE.Mesh(this.track(new THREE.TubeGeometry(curve, 160, 0.024, 5, false)), this.track(new THREE.MeshBasicMaterial({ color: 0x94dbed, transparent: true, opacity: 0.9 })));
    this.root.add(line);
    for (let layer = 0; layer < 3; layer += 1) {
      const grid = new THREE.GridHelper(18, 32, 0x315274, 0x284562);
      grid.position.set(0, -2.4 - layer * 0.7, -layer * 1.3);
      grid.material.transparent = true;
      grid.material.opacity = 0.28 - layer * 0.07;
      this.track(grid.geometry); this.track(grid.material);
      this.root.add(grid);
    }
    for (let index = 0; index < 5; index += 1) {
      const plane = new THREE.Mesh(this.track(new THREE.PlaneGeometry(15, 4)), this.track(new THREE.MeshPhysicalMaterial({ color: 0x244d75, transparent: true, opacity: 0.055, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false })));
      plane.position.set(0, 0, -2 - index * 1.2);
      plane.rotation.x = -0.16;
      this.root.add(plane);
    }
    const points = [];
    for (let index = 0; index < 110; index += 1) points.push((random() - 0.5) * 24, (random() - 0.5) * 11, (random() - 0.5) * 13);
    const geometry = this.track(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const stars = new THREE.Points(geometry, this.track(new THREE.PointsMaterial({ color: 0x78b6d5, size: 0.025, transparent: true, opacity: 0.6 })));
    this.root.add(stars);
    const ring = new THREE.Mesh(this.track(new THREE.TorusGeometry(6.9, 0.009, 3, 128)), this.track(new THREE.MeshBasicMaterial({ color: 0x315c8b, transparent: true, opacity: 0.45 })));
    ring.rotation.set(1.1, 0.2, 0.15);
    this.root.add(ring);
  }

  listen(target, event, handler) {
    target.addEventListener(event, handler);
    this.listeners.push(() => target.removeEventListener(event, handler));
  }

  bindEvents() {
    this.listen(this.canvas.parentElement, 'pointermove', event => {
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, (event.clientY - rect.top) / rect.height * 2 - 1);
    });
    this.listen(this.canvas.parentElement, 'pointerleave', () => this.pointer.set(0, 0));
    this.listen(document, 'visibilitychange', () => this.syncLoop());
    this.reducedMotion.addEventListener('change', event => {
      this.paused = event.matches;
      this.onStateChange?.(this.paused);
      this.syncLoop();
    });
    this.listen(window, 'scroll', () => {
      if (!this.paused) this.scrollPosition = window.scrollY;
    });
    this.listen(this.canvas, 'webglcontextlost', event => {
      event.preventDefault();
      this.renderer.setAnimationLoop(null);
      this.onError?.(new Error('WebGL context lost'));
    });
  }

  resize() {
    const { width, height } = this.canvas.parentElement.getBoundingClientRect();
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, this.camera);
  }

  render(time = 0) {
    const elapsed = time * 0.00025;
    this.root.rotation.y = -0.24 + this.pointer.x * 0.09 + Math.sin(elapsed * 0.4) * 0.045;
    this.root.rotation.x = -0.08 + this.pointer.y * 0.035;
    this.camera.position.y = 6 - Math.min(window.scrollY || 0, 500) * 0.002;
    this.camera.lookAt(0, 0.2, 0);
    this.candleGroups.forEach(({ body, wick, y, offset }) => {
      body.position.y = y + Math.sin(elapsed * 1.7 + offset) * 0.08;
      wick.position.y = body.position.y;
    });
    this.renderer.render(this.scene, this.camera);
  }

  syncLoop() {
    const active = this.visible && !this.paused && !document.hidden;
    this.renderer.setAnimationLoop(active ? time => this.render(time) : null);
    if (!active) this.renderer.render(this.scene, this.camera);
  }

  togglePause() {
    this.paused = !this.paused;
    this.onStateChange?.(this.paused);
    this.syncLoop();
  }

  destroy() {
    this.renderer?.setAnimationLoop(null);
    this.resizeObserver?.disconnect();
    this.visibilityObserver?.disconnect();
    this.listeners.forEach(remove => remove());
    this.resources.forEach(resource => resource.dispose());
    this.renderer?.dispose();
  }
}
