/*
 * The demo "footage": a small black-and-white podcast studio built in three.js.
 * The program monitor draws it live; the simulator also takes stills from it for the panel
 * (preview frame, background removal, object cut-out, a pasted product photo).
 *
 * Layers: 0 = everything, 1 = the host (person), 2 = the product shot set (off stage).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const HOST = 1, PRODUCT = 2;

function mat(color, rough = 0.6, metal = 0, extra = {}) {
  return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal }, extra));
}

function capsule(a, b, r, material) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len), 6, 14), material);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function textTexture(text, w, h, font, color = '#fff', bg = null) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// The laptop screen: a tiny Kol panel.
function screenTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, 512, 320);
  g.fillStyle = '#1c1c1f'; g.fillRect(0, 0, 512, 34);
  g.fillStyle = '#f5f5f7';
  [[22, 14, 6], [34, 8, 18], [46, 12, 10], [58, 10, 14]].forEach(([x, y, h]) => g.fillRect(x, 17 - h / 2, 6, h));
  g.fillStyle = '#2a2a2e'; g.fillRect(20, 52, 300, 150);
  g.fillStyle = '#fff'; g.font = 'bold 22px Arial'; g.textAlign = 'center'; g.fillText('Kol', 170, 135);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i === 2 ? '#f5f5f7' : '#232326';
    g.fillRect(340, 52 + i * 26, 152, 18);
  }
  g.fillStyle = '#f5f5f7'; g.fillRect(20, 250, 472, 40);
  g.fillStyle = '#000'; g.font = 'bold 18px Arial'; g.fillText('▶', 256, 276);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function noise(t, seed) {
  return Math.sin(t * 2.1 + seed) * 0.5 + Math.sin(t * 5.7 + seed * 2.3) * 0.3 + Math.sin(t * 11.3 + seed * 0.7) * 0.2;
}

export function createStudio(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Stills come from a second, off-screen renderer so the monitor never flickers.
  const shotCanvas = document.createElement('canvas');
  const shot = new THREE.WebGLRenderer({ canvas: shotCanvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  shot.toneMapping = renderer.toneMapping;
  shot.toneMappingExposure = renderer.toneMappingExposure;
  shot.shadowMap.enabled = true;
  shot.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const bgColor = new THREE.Color(0x060607);
  scene.background = bgColor;
  scene.fog = new THREE.Fog(0x060607, 7, 14);

  /* ---------- room ---------- */

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), mat(0x0d0d0e, 0.85));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const wall = new THREE.Mesh(new THREE.PlaneGeometry(16, 7), mat(0x18181b, 0.95));
  wall.position.set(0, 3.5, -2.3);
  wall.receiveShadow = true;
  scene.add(wall);

  // acoustic panels
  const panelMat = mat(0x111113, 1);
  [[-2.2, 2.2], [-1.35, 2.2], [1.35, 2.2], [2.2, 2.2], [-2.2, 1.25], [2.2, 1.25]].forEach(([x, y]) => {
    const p = new THREE.Mesh(new RoundedBoxGeometry(0.78, 0.82, 0.08, 3, 0.03), panelMat);
    p.position.set(x, y, -2.22);
    p.receiveShadow = true;
    scene.add(p);
  });

  // LED strips with soft glow
  const glow = glowTexture();
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const leds = [];
  [-3.2, -0.62, 0.62, 3.2].forEach((x, i) => {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.4, 0.035), ledMat);
    s.position.set(x, 1.75, -2.15);
    scene.add(s);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.scale.set(0.9, 3.4, 1);
    sp.position.set(x, 1.75, -2.1);
    scene.add(sp);
    leds.push(sp);
  });

  // bokeh far back
  for (let i = 0; i < 26; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0.05 + (i % 5) * 0.025, depthWrite: false, blending: THREE.AdditiveBlending }));
    const s = 0.12 + (i * 37 % 10) / 30;
    sp.scale.set(s, s, 1);
    sp.position.set(-4 + (i * 53 % 80) / 10, 0.6 + (i * 29 % 30) / 10, -2.05);
    scene.add(sp);
  }

  // shelf with a few things
  const shelfMat = mat(0x232326, 0.7);
  const shelf = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.04, 0.32, 2, 0.01), shelfMat);
  shelf.position.set(-1.8, 1.55, -2.05);
  shelf.castShadow = true;
  scene.add(shelf);
  [[-2.3, 0.26, 0x2c2c30], [-2.18, 0.3, 0x3a3a3f], [-2.06, 0.22, 0x1f1f22], [-1.95, 0.28, 0x48484d]].forEach(([x, h, c]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.09, h, 0.22), mat(c, 0.8));
    b.position.set(x, 1.57 + h / 2, -2.05);
    b.castShadow = true;
    scene.add(b);
  });
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.14, 24), mat(0xd9d9dc, 0.4));
  pot.position.set(-1.45, 1.64, -2.05);
  scene.add(pot);
  const leafMat = mat(0x2b2b2e, 0.8);
  for (let i = 0; i < 9; i++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), leafMat);
    l.scale.set(1, 1.8, 0.5);
    const a = i / 9 * Math.PI * 2;
    l.position.set(-1.45 + Math.cos(a) * 0.06, 1.8 + (i % 3) * 0.04, -2.05 + Math.sin(a) * 0.06);
    l.rotation.z = Math.cos(a) * 0.5;
    scene.add(l);
  }

  // "ON AIR" sign, lit while the host speaks
  const signMat = new THREE.MeshStandardMaterial({
    color: 0x111111, emissive: 0xffffff, emissiveIntensity: 0.25,
    emissiveMap: textTexture('ON AIR', 512, 160, 'bold 96px Arial'), roughness: 0.4
  });
  const sign = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.27, 0.05, 3, 0.03), signMat);
  sign.position.set(1.8, 2.25, -2.18);
  scene.add(sign);

  /* ---------- desk ---------- */

  const deskMat = mat(0x252528, 0.45, 0.1);
  const desk = new THREE.Mesh(new RoundedBoxGeometry(2.6, 0.06, 1.05, 3, 0.02), deskMat);
  desk.position.set(0, 0.76, 0.5);
  desk.castShadow = desk.receiveShadow = true;
  scene.add(desk);
  const front = new THREE.Mesh(new RoundedBoxGeometry(2.5, 0.68, 0.04, 2, 0.01), mat(0x161618, 0.8));
  front.position.set(0, 0.4, 0.98);
  front.castShadow = front.receiveShadow = true;
  scene.add(front);

  // laptop
  const laptop = new THREE.Group();
  const lapMat = mat(0x9a9aa0, 0.35, 0.8);
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.018, 0.3, 2, 0.006), lapMat);
  base.castShadow = true;
  laptop.add(base);
  const lid = new THREE.Group();
  lid.position.set(0, 0.01, -0.15);
  lid.rotation.x = -0.32;
  const lidBox = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.29, 0.012, 2, 0.005), lapMat);
  lidBox.position.y = 0.145;
  lid.add(lidBox);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.41, 0.26), new THREE.MeshBasicMaterial({ map: screenTexture() }));
  screen.position.set(0, 0.145, 0.0065);
  lid.add(screen);
  laptop.add(lid);
  laptop.position.set(-0.62, 0.8, 0.55);
  laptop.rotation.y = 0.45 + Math.PI;
  scene.add(laptop);

  // mug
  const mug = new THREE.Group();
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.042, 0.11, 28), mat(0xe8e8ea, 0.25));
  cup.castShadow = true;
  mug.add(cup);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 10, 24), mat(0xe8e8ea, 0.25));
  handle.position.x = 0.05;
  mug.add(handle);
  mug.position.set(0.7, 0.845, 0.66);
  scene.add(mug);

  /* ---------- the host ---------- */

  const host = new THREE.Group();
  const sweater = mat(0x2f2f34, 0.95);
  const skin = mat(0xb9b5b1, 0.55);
  const dark = mat(0x121214, 0.6);
  const metalDark = mat(0x1a1a1c, 0.3, 0.7);

  const torsoProfile = [
    [0.0, 0.5], [0.2, 0.5], [0.23, 0.7], [0.255, 0.95], [0.26, 1.12], [0.23, 1.22], [0.14, 1.3], [0.06, 1.33], [0, 1.33]
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoProfile, 40), sweater);
  torso.scale.set(1.3, 1, 0.82);
  host.add(torso);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 10, 30), sweater);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.31;
  host.add(collar);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.16, 20), skin);
  neck.position.y = 1.38;
  host.add(neck);

  const head = new THREE.Group();
  head.position.y = 1.56;
  const eyes = [];
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.14, 40, 32), skin);
  skull.scale.set(1, 1.13, 1.04);
  head.add(skull);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.148, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.52), dark);
  hair.scale.set(1.02, 1.12, 1.06);
  hair.position.set(0, 0.012, -0.012);
  hair.rotation.x = -0.28;
  head.add(hair);
  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 12), skin);
    ear.scale.set(0.6, 1, 0.8);
    ear.position.set(side * 0.138, -0.005, 0);
    head.add(ear);
    const lens = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0055, 10, 32), metalDark);
    lens.position.set(side * 0.052, 0.012, 0.142);
    head.add(lens);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), dark);
    eye.position.set(side * 0.05, 0.012, 0.136);
    head.add(eye);
    eyes.push(eye);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 8), metalDark);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(side * 0.09, 0.016, 0.075);
    head.add(arm);
    // headphone cup
    const cupH = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.038, 28), metalDark);
    cupH.rotation.z = Math.PI / 2;
    cupH.position.set(side * 0.152, 0, -0.005);
    head.add(cupH);
  });
  const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 8), metalDark);
  bridge.rotation.z = Math.PI / 2;
  bridge.position.set(0, 0.016, 0.148);
  head.add(bridge);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 12), skin);
  nose.scale.set(0.8, 1.1, 1);
  nose.position.set(0, -0.022, 0.15);
  head.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.012, 0.01), dark);
  mouth.position.set(0, -0.068, 0.138);
  head.add(mouth);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.162, 0.011, 10, 48, Math.PI), metalDark);
  band.position.y = 0.005;
  head.add(band);
  host.add(head);

  // arms resting on the desk
  const arms = [];
  [-1, 1].forEach((side) => {
    const sh = new THREE.Vector3(side * 0.3, 1.16, 0);
    const el = new THREE.Vector3(side * 0.37, 0.87, 0.3);
    const ha = new THREE.Vector3(side * 0.17, 0.81, 0.56);
    const upper = capsule(sh, el, 0.062, sweater);
    const fore = capsule(el, ha, 0.052, sweater);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 18, 14), skin);
    hand.scale.set(1, 0.6, 1.25);
    hand.position.copy(ha).add(new THREE.Vector3(0, 0, 0.04));
    host.add(upper, fore, hand);
    arms.push({ fore, hand, base: hand.position.clone(), side });
  });

  host.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.layers.enable(HOST); } });
  host.layers.enable(HOST);
  scene.add(host);

  /* ---------- the microphone on a boom arm ---------- */

  function buildMic(withArm) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.17, 32), mat(0x1b1b1e, 0.35, 0.6));
    g.add(body);
    const grille = new THREE.Mesh(new THREE.CapsuleGeometry(0.041, 0.07, 8, 24), mat(0x2c2c30, 0.75, 0.4, { wireframe: false }));
    grille.position.y = 0.12;
    g.add(grille);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.006, 10, 32), mat(0xd0d0d4, 0.25, 0.9));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.083;
    g.add(ring);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    led.position.set(0, 0.0, 0.034);
    g.add(led);
    if (withArm) {
      const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.006, 8, 24, Math.PI), mat(0x101012, 0.4, 0.6));
      yoke.rotation.z = Math.PI;
      yoke.position.y = -0.02;
      g.add(yoke);
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
  const armMat = mat(0x141416, 0.4, 0.6);
  const p0 = new THREE.Vector3(0.95, 0.79, 0.82), p1 = new THREE.Vector3(0.95, 1.22, 0.82), p2 = new THREE.Vector3(0.3, 1.58, 0.55), p3 = new THREE.Vector3(0.12, 1.47, 0.36);
  scene.add(capsule(p0, p1, 0.012, armMat), capsule(p1, p2, 0.011, armMat), capsule(p2, p3, 0.01, armMat));
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.06), armMat);
  clamp.position.copy(p0);
  scene.add(clamp);
  const mic = buildMic(true);
  mic.position.copy(p3);
  mic.lookAt(0, 1.49, 0.15);
  mic.rotateX(Math.PI / 2);
  scene.add(mic);

  /* ---------- product shot set (for the "pasted photo") ---------- */

  const product = new THREE.Group();
  product.position.set(20, 0, 0);
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), mat(0x3a3a3f, 1));
  backdrop.position.set(0, 1.2, -0.8);
  product.add(backdrop);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.5, 48), mat(0xdcdcdf, 0.5));
  plinth.position.y = 0.25;
  plinth.receiveShadow = true;
  product.add(plinth);
  const prodMic = buildMic(false);
  prodMic.scale.setScalar(2.4);
  prodMic.position.set(0, 0.86, 0);
  prodMic.rotation.set(0.08, 0.5, -0.18);
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.03, 40), mat(0x151517, 0.3, 0.7));
  stand.position.y = 0.515;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2, 12), mat(0x151517, 0.3, 0.7));
  pole.position.y = 0.62;
  [prodMic, stand, pole].forEach((o) => {
    o.traverse((m) => { if (m.isMesh) { m.layers.enable(PRODUCT); m.castShadow = true; } });
    product.add(o);
  });
  scene.add(product);
  const prodLight = new THREE.SpotLight(0xffffff, 26, 8, 0.6, 0.6, 1.4);
  prodLight.position.set(21.5, 3, 2.2);
  prodLight.target.position.set(20, 0.8, 0);
  prodLight.castShadow = true;
  scene.add(prodLight, prodLight.target);

  /* ---------- light ---------- */

  const hemi = new THREE.HemisphereLight(0xffffff, 0x202022, 0.35);
  const key = new THREE.SpotLight(0xffffff, 38, 12, 0.55, 0.65, 1.5);
  key.position.set(-2.4, 3.3, 3.2);
  key.target.position.set(0, 1.2, 0.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0004;
  const rimL = new THREE.SpotLight(0xffffff, 22, 6, 0.5, 0.8, 1.4);
  rimL.position.set(-1.6, 2.6, -1.6);
  rimL.target.position.set(0, 1.4, 0);
  const rimR = rimL.clone();
  rimR.position.set(1.7, 2.6, -1.6);
  rimR.target = new THREE.Object3D();
  rimR.target.position.set(0, 1.4, 0);
  const fill = new THREE.PointLight(0xffffff, 2.2, 6, 1.6);
  fill.position.set(2, 1.4, 2.2);
  [hemi, key, key.target, rimL, rimL.target, rimR, rimR.target, fill].forEach((l) => { scene.add(l); });
  // lights see every layer, so cut-outs keep their light
  scene.traverse((o) => { if (o.isLight) o.layers.enableAll(); });

  /* ---------- cameras ---------- */

  const cam = new THREE.PerspectiveCamera(32, 16 / 9, 0.05, 40);
  const prodCam = new THREE.PerspectiveCamera(30, 16 / 10, 0.05, 20);
  prodCam.position.set(20.9, 1.25, 2.2);
  prodCam.lookAt(20, 0.9, 0);
  prodCam.layers.enableAll();
  cam.layers.enableAll();

  // A: front, slow push-in. B: handheld from the side – shakes unless stabilized.
  function placeCamera(c, o) {
    const t = o.t || 0;
    if (o.cam === 'B') {
      c.fov = 27 / (o.zoom || 1);
      c.position.set(-1.38, 1.5, 2.0);
      const look = new THREE.Vector3(-0.02, 1.45, 0.05);
      const k = o.shake || 0;
      if (k) {
        c.position.x += noise(t * 1.6, 1) * 0.045 * k;
        c.position.y += noise(t * 1.9, 4) * 0.035 * k;
        look.x += noise(t * 2.2, 7) * 0.03 * k;
        look.y += noise(t * 2.6, 2) * 0.03 * k;
      }
      c.lookAt(look);
      if (k) c.rotateZ(noise(t * 1.3, 9) * 0.03 * k);
    } else {
      c.fov = 31;
      c.position.set(Math.sin(t * 0.12) * 0.12, 1.4, 3.65 - Math.min(t, 30) * 0.012);
      c.lookAt(0, 1.27, 0.1);
    }
    c.updateProjectionMatrix();
  }

  // The host talks: head, mouth, hands; the sign glows.
  // o.idle (seconds of real time) keeps them alive while the video is paused: breathing, a glance, a blink.
  function pose(o) {
    const t = o.t || 0, a = o.amp || 0, live = o.idle != null, w = live ? o.idle : t;
    head.rotation.y = 0.1 * Math.sin(w * 0.55) + a * 0.06 * Math.sin(t * 4.3) + (live ? 0.12 * Math.sin(w * 0.23) : 0);
    head.rotation.x = 0.03 * Math.sin(w * 0.8) + a * 0.035 * Math.sin(t * 6.1);
    head.rotation.z = 0.02 * Math.sin(w * 0.37);
    head.position.y = 1.56 + a * 0.004 * Math.sin(t * 9) + 0.003 * Math.sin(w * 1.5);
    mouth.scale.y = 0.35 + a * (1.5 + 0.8 * Math.sin(t * 23));
    const blink = (w % 4.3) < 0.12 ? 0.15 : 1;
    eyes.forEach((e) => { e.scale.y = blink; });
    torso.scale.y = 1 + 0.01 * Math.sin(w * 1.5);
    arms.forEach((arm) => {
      const lift = a * 0.025 * (0.5 + 0.5 * Math.sin(t * 2.4 + arm.side)) + 0.004 * Math.sin(w * 0.9 + arm.side);
      arm.hand.position.set(arm.base.x, arm.base.y + lift, arm.base.z);
    });
    signMat.emissiveIntensity = 0.25 + a * 1.4 + (live ? 0.1 * (0.5 + 0.5 * Math.sin(w * 2.2)) : 0);
    leds.forEach((l, i) => { l.material.opacity = 0.2 + 0.04 * Math.sin(w * 0.6 + i); });
  }

  function size(r, w, h) {
    const c = r.domElement;
    if (c.width !== Math.round(w * r.getPixelRatio()) || c.height !== Math.round(h * r.getPixelRatio())) r.setSize(w, h, false);
  }

  // mode: 'full' | 'subject' (the person only, transparent) | 'mask' (white person on transparent)
  function renderWith(r, c, o, mode) {
    const prevBg = scene.background, prevFog = scene.fog;
    if (mode === 'subject' || mode === 'mask' || mode === 'productCut') { scene.background = null; scene.fog = null; }
    if (mode === 'subject' || mode === 'mask') c.layers.set(HOST);
    else if (mode === 'productCut') c.layers.set(PRODUCT);
    else c.layers.enableAll();
    const prevOverride = scene.overrideMaterial;
    if (mode === 'mask') scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    r.setClearColor(0x000000, 0);
    r.render(scene, c);
    scene.overrideMaterial = prevOverride;
    scene.background = prevBg;
    scene.fog = prevFog;
    c.layers.enableAll();
  }

  return {
    // Draws the monitor. o: { cam, t, amp, shake, zoom, mode }
    draw(o, w, h) {
      size(renderer, w, h);
      cam.aspect = w / h;
      pose(o);
      placeCamera(cam, o);
      renderWith(renderer, cam, o, o.mode || 'full');
    },
    // A still as a data URL. mode: full | subject | mask | product | productCut
    still(o, w = 960, h = 540, type = 'image/jpeg') {
      shot.setPixelRatio(1);
      size(shot, w, h);
      if (o.mode === 'product' || o.mode === 'productCut') {
        prodCam.aspect = w / h;
        prodCam.updateProjectionMatrix();
        renderWith(shot, prodCam, o, o.mode === 'productCut' ? 'productCut' : 'full');
      } else {
        const c = cam.clone();
        c.aspect = w / h;
        pose(o);
        placeCamera(c, o);
        renderWith(shot, c, o, o.mode || 'full');
      }
      return shotCanvas.toDataURL(o.mode === 'full' || o.mode === 'product' ? type : 'image/png', 0.86);
    },
    // Raw pixels of the person's silhouette (for the cut-out clicks).
    maskPixels(o, w, h) {
      const url = this.still(Object.assign({}, o, { mode: 'mask' }), w, h);
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          resolve(g.getImageData(0, 0, w, h));
        };
        img.src = url;
      });
    }
  };
}
