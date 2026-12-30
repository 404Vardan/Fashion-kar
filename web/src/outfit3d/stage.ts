import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildMannequin, type FigureStyle } from "./body";
import { buildGarment, disposeGroup, dressable, type BuiltGarment, type OutfitPiece } from "./garments";

/**
 * The 3D fitting room: studio-lit clothes on an invisible mannequin (or a linen dress form) on a
 * soft floor, turned with a finger. New garments drape on from the shoulders down behind a gold
 * seam; removed ones lift off. Renders only while visible, and stops when the tab is hidden.
 */

interface Live extends BuiltGarment {
  key: string;
  state: "in" | "on" | "out";
  t: number;
}

const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const TOP = 1.92;
const BOTTOM = -0.05;

export class FittingRoom {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private clock = new THREE.Clock();
  private figure = new THREE.Group();
  private mannequin: THREE.Group;
  private live = new Map<string, Live>();
  // where "reset view" returns to; in focus mode it is fitted to the garment
  private home = { pos: new THREE.Vector3(0.9, 1.15, 3.7), target: new THREE.Vector3(0, 0.93, 0) };
  private focus = false;
  private raf = 0;
  private visible = true;
  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private onVis = () => this.loop();
  private reduced: boolean;

  constructor(private host: HTMLElement, style: FigureStyle = "ghost", opts: { focus?: boolean } = {}) {
    this.focus = Boolean(opts.focus);
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.touchAction = "none";
    this.renderer.domElement.setAttribute("aria-label", "3D outfit preview. Drag to turn it.");
    this.renderer.domElement.setAttribute("role", "img");
    host.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environmentIntensity = 0.6;

    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
    this.camera.position.set(0.9, 1.15, 3.7);

    // product-photography lighting: big warm key, cool rim to separate the silhouette, soft fill
    const key = new THREE.DirectionalLight("#fff1dc", 2.2);
    key.position.set(1.6, 3.2, 2.4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -1;
    key.shadow.camera.right = 1;
    key.shadow.camera.top = 2.1;
    key.shadow.camera.bottom = -0.2;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 6;
    const rim = new THREE.DirectionalLight("#d8e8ff", 1.8);
    rim.position.set(-2.2, 2.4, -2.6);
    const kick = new THREE.DirectionalLight("#ffe4c8", 0.6);
    kick.position.set(2.6, 1.0, -1.8);
    const fill = new THREE.HemisphereLight("#fff8ef", "#c7a98a", 0.65);
    this.scene.add(key, rim, kick, fill);

    // floor: a soft pool of light plus a contact shadow
    const glow = document.createElement("canvas");
    glow.width = glow.height = 256;
    const g = glow.getContext("2d")!;
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, "rgba(255,255,255,0.75)");
    grad.addColorStop(0.55, "rgba(255,246,232,0.35)");
    grad.addColorStop(1, "rgba(255,246,232,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const pool = new THREE.Mesh(
      new THREE.CircleGeometry(1.1, 64),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glow), transparent: true, depthWrite: false })
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.001;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.0, 64), new THREE.ShadowMaterial({ opacity: 0.2 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.002;
    shadow.receiveShadow = true;
    this.scene.add(pool, shadow);

    this.mannequin = buildMannequin(style);
    this.figure.add(this.mannequin);
    this.scene.add(this.figure);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.93, 0);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = this.focus ? 0.45 : 1.4;
    this.controls.maxDistance = 5;
    this.controls.minPolarAngle = 0.85;
    this.controls.maxPolarAngle = 1.75;
    this.controls.autoRotate = !this.reduced;
    this.controls.autoRotateSpeed = 0.9;
    this.controls.addEventListener("start", () => (this.controls.autoRotate = false));
    this.controls.update();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.io = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      this.loop();
    });
    this.io.observe(host);
    document.addEventListener("visibilitychange", this.onVis);
    this.resize();
    this.loop();
  }

  setStyle(style: FigureStyle) {
    this.figure.remove(this.mannequin);
    disposeGroup(this.mannequin);
    this.mannequin = buildMannequin(style);
    this.figure.add(this.mannequin);
    this.loop();
  }

  setPieces(pieces: OutfitPiece[]) {
    const wanted = dressable(pieces);
    const keyOf = (p: OutfitPiece) => `${p.id}|${p.cutout_url || ""}`;
    const keys = new Set(wanted.map(keyOf));
    for (const [k, g] of this.live)
      if (!keys.has(k) && g.state !== "out") {
        g.state = "out";
        g.t = 0;
      }
    for (const p of wanted) {
      const k = keyOf(p);
      const cur = this.live.get(k);
      if (cur) {
        if (cur.state === "out") {
          cur.state = "in";
          cur.t = 0;
        }
        continue;
      }
      const built = buildGarment(p);
      // render outer layers after inner ones so their edges win where they touch
      built.group.traverse((o) => (o.renderOrder = built.layer));
      const grow = 1 + built.layer * 0.004;
      built.group.scale.set(grow, 1, grow);
      this.figure.add(built.group);
      this.live.set(k, { ...built, key: k, state: this.reduced ? "on" : "in", t: 0 });
      if (this.reduced) built.uniforms.uReveal.value = BOTTOM;
    }
    if (this.focus) this.frameGarments();
    this.loop();
  }

  /** Current view as a PNG data URL (for "Save image"). */
  snapshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  /** Product-page framing: fit the camera to the garments on show (one piece, usually). */
  private frameGarments() {
    const box = new THREE.Box3();
    for (const g of this.live.values()) if (g.state !== "out") box.expandByObject(g.group);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    // distance that fits the height and the width (the piece turns, so use its widest side)
    const span = Math.max(size.x, size.z);
    const dist = Math.max(size.y / 2 / Math.tan(vfov / 2), span / 2 / Math.tan(hfov / 2)) * 1.3 + span / 2;
    const dir = new THREE.Vector3(0.22, 0.12, 1).normalize();
    this.home = { pos: center.clone().addScaledVector(dir, Math.max(0.55, dist)), target: center };
    this.camera.position.copy(this.home.pos);
    this.controls.target.copy(this.home.target);
    this.controls.maxDistance = Math.max(2.5, dist * 2.5);
    this.controls.update();
  }

  resetView() {
    this.camera.position.copy(this.home.pos);
    this.controls.target.copy(this.home.target);
    this.controls.autoRotate = !this.reduced;
    this.loop();
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    // keep the whole figure in frame on narrow screens
    this.camera.fov = w / h < 0.75 ? 34 : 28;
    this.camera.updateProjectionMatrix();
    if (this.focus) this.frameGarments();
    this.renderer.render(this.scene, this.camera);
  }

  private loop = () => {
    cancelAnimationFrame(this.raf);
    if (!this.visible || document.hidden) return;
    this.raf = requestAnimationFrame(this.tick);
  };

  private tick = () => {
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;
    for (const [k, g] of this.live) {
      g.uniforms.uTime.value = time;
      if (g.state === "in") {
        g.t += dt / 0.9;
        g.uniforms.uReveal.value = TOP + (BOTTOM - TOP) * ease(g.t);
        if (g.t >= 1) g.state = "on";
      } else if (g.state === "out") {
        g.t += dt / 0.45;
        g.uniforms.uReveal.value = BOTTOM + (TOP - BOTTOM) * ease(g.t);
        if (g.t >= 1) {
          this.figure.remove(g.group);
          disposeGroup(g.group);
          this.live.delete(k);
        }
      }
    }
    if (!this.reduced) this.figure.position.y = Math.sin(time * 1.2) * 0.003; // breathing
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.tick);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.io.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    this.controls.dispose();
    disposeGroup(this.scene);
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
