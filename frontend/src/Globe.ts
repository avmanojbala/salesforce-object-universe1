import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Cloud, Graph } from './types';

const R = 3;
interface NodeEntry { fields: number; id: string; mesh: THREE.Mesh; label: CSS2DObject; base: THREE.Color; pos: THREE.Vector3 }
interface EdgeEntry { line: THREE.Line; source: string; target: string }

export class Globe {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private labels = new CSS2DRenderer();
  private controls: OrbitControls;
  private nodes = new Map<string, NodeEntry>();
  private edges: EdgeEntry[] = [];
  private ray = new THREE.Raycaster();
  private raf = 0;
  private selected: string | null = null;
  private visible: Set<string> | null = null;
  private flyTo: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
  private ro: ResizeObserver;
  private down = { x: 0, y: 0 };
  private hover: string | null = null;
  private frame = 0;

  constructor(private el: HTMLElement, graph: Graph, clouds: Cloud[], private onSelect: (id: string) => void) {
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    this.camera.position.set(0, 1.5, 10);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);
    this.labels.domElement.className = 'globe-labels';
    el.appendChild(this.labels.domElement);

    this.controls = new OrbitControls(this.camera, this.labels.domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 5; this.controls.maxDistance = 16;
    this.controls.autoRotate = true; this.controls.autoRotateSpeed = 0.5;
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; this.flyTo = null; });

    this.buildGlobe();
    this.buildStars();
    const colors = new Map(clouds.map((c) => [c.id, c.color]));
    const n = graph.nodes.length;
    graph.nodes.forEach((node, i) => {
      // Fibonacci lattice spreads any number of objects evenly over the sphere.
      const y = n === 1 ? 0 : 1 - (i / (n - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = i * Math.PI * (3 - Math.sqrt(5));
      const pos = new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r).multiplyScalar(R);
      const base = new THREE.Color(colors.get(node.cloudId ?? '') ?? '#94a3b8');
      // Dots shrink as the catalog grows so neighbours never merge into a blob.
      const size = (0.16 + Math.min(node.fieldCount, 80) * 0.0025) * Math.min(1, Math.sqrt(40 / n) + 0.15);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 24, 24), new THREE.MeshStandardMaterial({ color: base, emissive: base, emissiveIntensity: 0.55, roughness: 0.4 }));
      mesh.position.copy(pos); mesh.userData.id = node.id;
      this.scene.add(mesh);
      const div = document.createElement('div');
      div.className = 'globe-label'; div.textContent = node.label;
      const label = new CSS2DObject(div); label.position.set(0, size + 0.22, 0); mesh.add(label);
      this.nodes.set(node.id, { fields: node.fieldCount, id: node.id, mesh, label, base, pos });
    });
    for (const e of graph.edges) {
      const a = this.nodes.get(e.source), b = this.nodes.get(e.target);
      if (!a || !b) continue;
      const mid = a.pos.clone().add(b.pos).multiplyScalar(0.5).normalize().multiplyScalar(R * 1.35);
      const pts = new THREE.QuadraticBezierCurve3(a.pos, mid, b.pos).getPoints(40);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7aa2d6, transparent: true, opacity: 0.35 }));
      this.scene.add(line); this.edges.push({ line, source: e.source, target: e.target });
    }
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(6, 8, 6); this.scene.add(sun);

    const dom = this.labels.domElement;
    dom.addEventListener('pointerdown', (ev) => { this.down = { x: ev.clientX, y: ev.clientY }; });
    dom.addEventListener('pointerup', (ev) => {
      if (Math.hypot(ev.clientX - this.down.x, ev.clientY - this.down.y) > 5) return; // was a drag
      const id = this.pick(ev); if (id) this.onSelect(id);
    });
    dom.addEventListener('pointermove', (ev) => { const id = this.pick(ev); dom.style.cursor = id ? 'pointer' : 'grab'; if (id !== this.hover) { this.hover = id; this.declutter(); } });

    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el); this.resize();
    this.loop();
  }

  private buildGlobe() {
    const g = new THREE.Mesh(new THREE.SphereGeometry(R * 0.98, 48, 48), new THREE.MeshStandardMaterial({ color: 0x0b1b33, transparent: true, opacity: 0.75, roughness: 0.9 }));
    const grid = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 16), new THREE.MeshBasicMaterial({ color: 0x2a4a7a, wireframe: true, transparent: true, opacity: 0.25 }));
    this.scene.add(g, grid);
  }
  private buildStars() {
    const p: number[] = [];
    for (let i = 0; i < 700; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(30 + Math.random() * 20); p.push(v.x, v.y, v.z); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    this.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x9fb4d4, size: 0.12, sizeAttenuation: true })));
  }
  private pick(ev: PointerEvent): string | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const hits = this.ray.intersectObjects([...this.nodes.values()].filter((n) => !this.visible || this.visible.has(n.id)).map((n) => n.mesh), false);
    return hits[0]?.object.userData.id ?? null;
  }
  private resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h); this.labels.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** `visible` = object ids that match the active filter; null = show all. */
  setFilter(visible: Set<string> | null) { this.visible = visible; this.refresh(); }
  setSelected(id: string | null, focus = true) {
    this.selected = id; this.refresh();
    const n = id ? this.nodes.get(id) : null;
    if (n && focus) {
      this.controls.autoRotate = false;
      const dist = this.camera.position.length();
      this.flyTo = { from: this.camera.position.clone(), to: n.pos.clone().normalize().multiplyScalar(dist), t: 0 };
    }
  }
  private refresh() {
    for (const n of this.nodes.values()) {
      const on = !this.visible || this.visible.has(n.id);
      const m = n.mesh.material as THREE.MeshStandardMaterial;
      m.opacity = on ? 1 : 0.15; m.transparent = !on;
      m.emissiveIntensity = n.id === this.selected ? 1.4 : 0.55;
      n.mesh.scale.setScalar(n.id === this.selected ? 1.5 : 1);
      n.label.element.style.opacity = on ? '1' : '0.2';
      n.label.element.classList.toggle('selected', n.id === this.selected);
    }
    for (const e of this.edges) {
      const on = (!this.visible || (this.visible.has(e.source) && this.visible.has(e.target)));
      const hot = this.selected && (e.source === this.selected || e.target === this.selected);
      const m = e.line.material as THREE.LineBasicMaterial;
      m.opacity = !on ? 0.05 : hot ? 0.95 : 0.3; m.color.set(hot ? 0xffd166 : 0x7aa2d6);
    }
  }
  /**
   * Shows only labels that face the camera and don't overlap one another.
   * Selected, hovered and larger objects win; everything else appears as you zoom in or rotate.
   */
  private declutter() {
    this.camera.updateMatrixWorld();
    const cam = this.camera.position.clone().normalize();
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    const v = new THREE.Vector3();
    const zoom = this.camera.position.length();
    const pad = 6 + zoom * 0.6; // more breathing room when zoomed out
    const cands: { n: NodeEntry; x: number; y: number; w: number; pri: number }[] = [];
    for (const n of this.nodes.values()) {
      const on = !this.visible || this.visible.has(n.id);
      const front = n.pos.clone().normalize().dot(cam) > 0.2;
      const force = n.id === this.selected || n.id === this.hover;
      if (!on || (!front && !force)) { n.label.visible = false; continue; }
      v.copy(n.pos).project(this.camera);
      cands.push({ n, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, w: n.label.element.textContent!.length * 6.6 + 14, pri: force ? 1e9 : n.fields });
    }
    cands.sort((a, b) => b.pri - a.pri);
    const placed: typeof cands = [];
    for (const c of cands) {
      const ok = c.pri >= 1e9 || placed.every((p) => Math.abs(p.x - c.x) > (p.w + c.w) / 2 + pad || Math.abs(p.y - c.y) > 18 + pad);
      c.n.label.visible = ok;
      if (ok) placed.push(c);
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (this.flyTo) {
      this.flyTo.t = Math.min(1, this.flyTo.t + 0.03);
      const k = 1 - Math.pow(1 - this.flyTo.t, 3);
      this.camera.position.lerpVectors(this.flyTo.from, this.flyTo.to, k).setLength(this.flyTo.from.length());
      if (this.flyTo.t >= 1) this.flyTo = null;
    }
    this.controls.update();
    if (this.frame++ % 4 === 0) this.declutter();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  };
  dispose() {
    cancelAnimationFrame(this.raf); this.ro.disconnect(); this.controls.dispose(); this.renderer.dispose();
    this.renderer.domElement.remove(); this.labels.domElement.remove();
  }
}
