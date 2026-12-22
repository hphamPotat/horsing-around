import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Animator, MOVES, type Move } from './horse/Animator';
import { Horse } from './horse/Horse';
import { COATS, applyCoat } from './horse/coat';
import { Meadow } from './scene/Meadow';
import horseUrl from '/horse.bin?url';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const res = await fetch(horseUrl);
  if (!res.ok) throw new Error(`horse.bin: ${res.status}`);
  const horse = new Horse(await res.arrayBuffer());

  const small = Math.min(innerWidth, innerHeight) < 600;
  const scene = new THREE.Scene();
  const meadow = new Meadow(scene, renderer, small ? 45000 : 110000);
  scene.add(horse.group);
  const anim = new Animator(horse);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 900);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.enablePan = false;
  orbit.minDistance = 0.7; orbit.maxDistance = 22;
  orbit.maxPolarAngle = Math.PI * 0.497;

  // ── camera views (relative to the horse's heading) ──
  type View = { name: string; eye: [number, number, number]; at: [number, number, number]; follow?: 'head' };
  const VIEWS: View[] = [
    { name: 'Portrait', eye: [4.2, 1.55, 4.6], at: [0.15, 1.05, 0] },
    { name: 'Side', eye: [0.2, 1.25, 6.4], at: [0.2, 1.05, 0] },
    { name: 'Front', eye: [6, 1.5, 0.35], at: [0, 1.1, 0] },
    { name: 'Behind', eye: [-5.6, 2.1, -1.5], at: [0, 1.05, 0] },
    { name: 'Head', eye: [2.55, 1.85, 1.75], at: [1.12, 1.72, 0], follow: 'head' },
  ];
  let view = VIEWS[0], glide = 0;
  const target = new THREE.Vector3(), goalEye = new THREE.Vector3(), tmp = new THREE.Vector3();
  const headRest = new THREE.Vector3(1.045, 1.89, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  const viewTarget = (out: THREE.Vector3) => {
    out.set(...view.at);
    if (view.follow) out.add(horse.bones.head.getWorldPosition(tmp).applyAxisAngle(Y, -anim.heading).sub(headRest));
    return out.applyAxisAngle(Y, anim.heading);
  };
  const fit = (aspect: number, v = view) => Math.max(1, (v.follow ? 0.85 : 1.35) / aspect);
  const eyeFor = (v: View) => {
    const at = new THREE.Vector3(...v.at), d = new THREE.Vector3(...v.eye).sub(at);
    // keep the whole horse in frame on narrow screens
    d.multiplyScalar(fit(camera.aspect, v));
    return d.add(at).applyAxisAngle(Y, anim.heading);
  };
  const setView = (v: View, snap = false) => {
    view = v; glide = 1;
    goalEye.copy(eyeFor(v));
    if (snap) { camera.position.copy(goalEye); viewTarget(target); orbit.target.copy(target); glide = 0; }
    press(viewBtns, VIEWS.indexOf(v));
  };

  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
    const before = fit(camera.aspect);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    // step back or closer so the horse stays framed when the window changes shape
    camera.position.sub(orbit.target).multiplyScalar(fit(camera.aspect) / before).add(orbit.target);
  };
  addEventListener('resize', resize);
  resize();

  // ── interface ──
  const button = (box: HTMLElement, label: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.setAttribute('aria-pressed', 'false');
    b.onclick = fn; box.append(b);
    return b;
  };
  const press = (list: HTMLElement[], i: number) => list.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
  const viewBtns = VIEWS.map((v) => button($('.views'), v.name, () => setView(v)));
  const gaitBtns = MOVES.map((m) => button($('.gaits'), m[0].toUpperCase() + m.slice(1), () => setMove(m)));
  const grazeBtn = button($('.acts'), 'Graze', () => { anim.grazing = !anim.grazing; if (anim.grazing) anim.move = 'stand'; sync(); });
  const rearBtn = button($('.acts'), 'Rear', () => { anim.rear(); sync(); });
  rearBtn.removeAttribute('aria-pressed');
  const slowBtn = button($('.acts'), 'Slow motion', () => { anim.timeScale = anim.timeScale < 1 ? 1 : 0.2; sync(); });
  let coat = COATS[0];
  const coatBtns = COATS.map((c, i) => {
    const b = button($('.coats'), '', () => { coat = c; press(coatBtns, i); });
    b.style.background = c.swatch; b.title = c.name; b.setAttribute('aria-label', c.name);
    return b;
  });
  const sync = () => {
    press(gaitBtns, anim.grazing ? -1 : MOVES.indexOf(anim.move));
    grazeBtn.setAttribute('aria-pressed', String(anim.grazing));
    slowBtn.setAttribute('aria-pressed', String(anim.timeScale < 1));
  };
  const setMove = (m: Move) => { anim.move = m; anim.grazing = false; sync(); };
  press(coatBtns, 0); sync(); applyCoat(coat, 1);

  const keys = new Set<string>();
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (e.repeat) return;
    const i = MOVES.indexOf(anim.move);
    if (k === 'w' || k === 'arrowup') setMove(MOVES[Math.min(4, i + 1)]);
    else if (k === 's' || k === 'arrowdown') setMove(MOVES[Math.max(0, i - 1)]);
    else if (k === 'g') grazeBtn.click();
    else if (k === 'r') rearBtn.click();
    else if (k >= '1' && k <= '5') setMove(MOVES[Number(k) - 1]);
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  // ── pointer: gaze and petting ──
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(9, 9);
  type Part = 'head' | 'neck' | 'body' | 'rump';
  const zones: [string, Part, number, [number, number, number]][] = [
    ['head', 'head', 0.17, [0.08, -0.05, 0]], ['head', 'head', 0.12, [0.27, -0.27, 0]],
    ['neck2', 'neck', 0.22, [0, 0, 0]], ['neck4', 'neck', 0.17, [0, 0, 0]],
    ['chest', 'body', 0.36, [0.3, -0.2, 0]], ['root', 'body', 0.35, [0, -0.15, 0]], ['pelvis', 'rump', 0.36, [-0.25, -0.1, 0]],
  ];
  const sphere = new THREE.Sphere(), hitAt = new THREE.Vector3();
  const pick = () => {
    ray.setFromCamera(ndc, camera);
    let best: { part: Part; at: THREE.Vector3; d: number } | null = null;
    for (const [bone, part, r, o] of zones) {
      sphere.set(horse.bones[bone].localToWorld(new THREE.Vector3(...o)), r);
      if (!ray.ray.intersectSphere(sphere, hitAt)) continue;
      const d = hitAt.distanceTo(ray.ray.origin);
      if (best && best.d <= d) continue;
      const local = horse.bones[bone].worldToLocal(hitAt.clone());
      const rest = new THREE.Vector3();
      for (let b: THREE.Object3D | null = horse.bones[bone]; b instanceof THREE.Bone; b = b.parent) rest.add(horse.rest[b.name]);
      best = { part, at: rest.add(local), d };
    }
    return best;
  };
  let down: [number, number] | null = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; glide = 0; canvas.classList.add('drag'); });
  addEventListener('pointerup', (e) => {
    canvas.classList.remove('drag');
    if (down && e.target === canvas && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) {
      ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
      const h = pick();
      if (h) anim.touch(h.part, [h.at.x, h.at.y, h.at.z]);
    }
    down = null;
  });
  let pointerIn = false;
  addEventListener('pointermove', (e) => { pointerIn = e.pointerType === 'mouse'; ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); });
  document.documentElement.addEventListener('pointerleave', () => { pointerIn = false; });
  canvas.addEventListener('wheel', () => { glide = 0; }, { passive: true });
  const gazeTarget = new THREE.Vector3();
  const updateGaze = () => {
    if (!pointerIn || down) { anim.look.yaw *= 0.98; anim.look.pitch *= 0.98; return; }
    // look at the point under the cursor on a plane between the horse and the camera
    ray.setFromCamera(ndc, camera);
    gazeTarget.copy(ray.ray.direction).multiplyScalar(camera.position.length() * 0.6).add(ray.ray.origin);
    gazeTarget.applyAxisAngle(Y, -anim.heading).sub(tmp.set(0.9, 1.75, 0));
    const yaw = Math.atan2(-gazeTarget.z, gazeTarget.x);
    anim.look.yaw = Math.abs(yaw) > 2.4 ? 0 : THREE.MathUtils.clamp(yaw, -0.95, 0.95);
    anim.look.pitch = THREE.MathUtils.clamp(Math.atan2(gazeTarget.y, Math.hypot(gazeTarget.x, gazeTarget.z)) * 0.5, -0.3, 0.22);
  };

  // ── loop ──
  const offset = new THREE.Vector2(), old = new THREE.Vector3();
  let last = performance.now(), clock = 0;
  const frame = (dt: number) => {
    clock += dt;
    const left = keys.has('a') || keys.has('arrowleft'), right = keys.has('d') || keys.has('arrowright');
    anim.steer = (left ? 1 : 0) - (right ? 1 : 0);
    updateGaze();
    const h0 = anim.heading;
    anim.update(dt);
    const dist = anim.speed * Math.min(0.05, dt) * anim.timeScale;
    offset.x += Math.cos(anim.heading) * dist;
    offset.y -= Math.sin(anim.heading) * dist;
    horse.group.rotation.y = anim.heading;
    horse.group.updateMatrixWorld(true);
    applyCoat(coat, 1 - Math.exp(-dt * 5));

    old.copy(target);
    viewTarget(target);
    if (glide > 0) {
      const k = 1 - Math.exp(-dt * 4.5);
      goalEye.copy(eyeFor(view));
      camera.position.lerp(goalEye, k);
      orbit.target.lerp(target, k);
      if (camera.position.distanceTo(goalEye) < 0.01) glide = 0;
    } else {
      // stay with the horse: follow its head, and swing round with it while it turns
      camera.position.add(tmp.subVectors(target, old));
      orbit.target.copy(target);
      const dh = anim.heading - h0;
      if (dh && !view.follow) camera.position.sub(target).applyAxisAngle(Y, dh).add(target);
    }
    orbit.update();
    if (camera.position.y < 0.12) camera.position.y = 0.12;
    meadow.update(clock, offset, anim.speed, camera.position);
    renderer.render(scene, camera);
  };
  setView(VIEWS[0], true);
  renderer.setAnimationLoop((now) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!paused) frame(dt); });
  let paused = false;

  if (import.meta.env.DEV) {
    // inspection hook: freeze any pose from any camera
    Object.assign(window, {
      horseDebug: {
        anim, horse, camera, orbit, renderer, scene,
        shot(o: { move?: Move | 'graze' | 'rear'; phase?: number; eye: number[]; at: number[]; coat?: number; fov?: number }) {
          paused = true; pointerIn = false; glide = 0;
          const m = o.move ?? 'stand';
          anim.grazing = m === 'graze';
          anim.move = m === 'graze' || m === 'rear' ? 'stand' : m;
          if (m === 'rear') anim.rear(true);
          coat = COATS[o.coat ?? 0]; applyCoat(coat, 1);
          for (let i = 0; i < (m === 'rear' ? 38 : 60); i++) anim.update(0.035);
          if (o.phase !== undefined) { anim.phase = o.phase; anim.update(0.0001); }
          horse.group.rotation.y = anim.heading; horse.group.updateMatrixWorld(true);
          camera.fov = o.fov ?? 30; camera.updateProjectionMatrix();
          camera.position.set(o.eye[0], o.eye[1], o.eye[2]); camera.lookAt(o.at[0], o.at[1], o.at[2]);
          meadow.update(1, offset, 0, camera.position);
          renderer.render(scene, camera);
        },
        play() { paused = false; },
      },
    });
  }
  $('.ui').hidden = false;
  $('#loading').style.opacity = '0';
}

start().catch((e: unknown) => {
  console.error(e);
  $('#loading').textContent = 'The horse could not be loaded. This page needs WebGL 2; try a current browser.';
});
