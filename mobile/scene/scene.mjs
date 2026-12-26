// The 3D scenes: the robot helper, and two people talking on the Translate screen. Runs in a WebView in the app and in an
// iframe on the website. `npm run build:scene` builds it for both. The app drives it with window.asta.set({...}).
import {
  AmbientLight, CanvasTexture, CapsuleGeometry, Clock, Color, CircleGeometry, CylinderGeometry, DirectionalLight, Group,
  HemisphereLight, LatheGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, SphereGeometry,
  SplineCurve, Sprite, SpriteMaterial, TorusGeometry, Vector2, WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// The blue look of the app (components/ui.tsx and AstaBot).
const C = { ink: "#14243d", violet: "#6b65eb", pale: "#e9eeff", coral: "#ff7a6b", cyan: "#7df3f5", mint: "#0eae96" };
const tell = (msg) => (window.ReactNativeWebView ?? (window.parent !== window ? { postMessage: (m) => window.parent.postMessage(m, "*") } : null))?.postMessage(JSON.stringify(msg));
const mat = (color, o = {}) => new MeshStandardMaterial({ color, roughness: 0.55, ...o });
const glow = (color, o = {}) => new MeshBasicMaterial({ color, ...o });
const mesh = (geo, material, x = 0, y = 0, z = 0, parent) => {
  const m = new Mesh(geo, material);
  m.position.set(x, y, z);
  parent?.add(m);
  return m;
};
const ball = (r, material, x, y, z, parent) => mesh(new SphereGeometry(r, 28, 20), material, x, y, z, parent);
const damp = (from, to, speed, dt) => from + (to - from) * (1 - Math.exp(-speed * dt));
/** A turned shape (like pottery) through the given [radius, height] points, with smooth sides. */
const turned = (points) => new LatheGeometry(new SplineCurve(points.map(([x, y]) => new Vector2(x, y))).getPoints(36).map((p) => new Vector2(Math.max(0, p.x), p.y)), 40);
/** Speech-like mouth opening, 0-1: syllables with short pauses. */
const speech = (t) => Math.max(0, Math.sin(t * 13) * 0.5 + Math.sin(t * 21.7) * 0.3 + 0.3) * (Math.sin(t * 2.3) > -0.8 ? 1 : 0.1);
/** 1 = open. A quick blink every few seconds, different for each character. */
const blink = (t, seed) => { const p = (t + seed) % 3.7; return p < 0.14 ? Math.abs(p - 0.07) / 0.07 : 1; };

/* ---------- robot ---------- */
function makeRobot() {
  const root = new Group(), body = new Group(), head = new Group();
  root.add(body);
  body.add(head);
  const shell = mat(C.pale, { roughness: 0.35 }), trimming = mat(C.violet, { roughness: 0.4 }), dark = mat("#182344", { roughness: 0.25 }), metal = mat("#5b6a94", { roughness: 0.35, metalness: 0.4 });

  mesh(turned([[0, -0.62], [0.2, -0.6], [0.42, -0.42], [0.54, -0.1], [0.5, 0.2], [0.34, 0.4], [0, 0.44]]), trimming, 0, -0.55, 0, body);
  mesh(new TorusGeometry(0.535, 0.035, 12, 48), shell, 0, -0.66, 0, body).rotation.x = Math.PI / 2;
  const heart = ball(0.1, glow(C.cyan), 0, -0.42, 0.45, body);
  heart.scale.z = 0.5;
  mesh(new CylinderGeometry(0.13, 0.16, 0.16, 20), metal, 0, -0.1, 0, body);
  const jet = mesh(new CylinderGeometry(0.17, 0.04, 0.36, 24, 1, true), glow(C.cyan, { transparent: true, opacity: 0.55, side: 2 }), 0, -1.34, 0, body);

  head.position.y = 0.46;
  mesh(new RoundedBoxGeometry(1.5, 1.08, 1.05, 6, 0.36), shell, 0, 0, 0, head);
  mesh(new RoundedBoxGeometry(1.2, 0.76, 0.2, 6, 0.1), dark, 0, -0.01, 0.46, head);
  const eyes = [-0.27, 0.27].map((x) => mesh(new CapsuleGeometry(0.085, 0.1, 6, 16), glow(C.cyan), x, 0.08, 0.565, head));
  eyes.forEach((e) => (e.scale.z = 0.25));
  const smiles = [-0.27, 0.27].map((x) => mesh(new TorusGeometry(0.1, 0.034, 10, 24, Math.PI), glow(C.cyan), x, 0.04, 0.565, head));
  const mouth = mesh(new CapsuleGeometry(0.035, 0.16, 6, 14), glow(C.cyan), 0, -0.19, 0.565, head);
  mouth.rotation.z = Math.PI / 2;
  const cheeks = [-0.44, 0.44].map((x) => mesh(new CircleGeometry(0.06, 20), glow("#ff8a7a", { transparent: true, opacity: 0.75 }), x, -0.12, 0.566, head));
  [-1, 1].forEach((s) => {
    mesh(new CylinderGeometry(0.2, 0.2, 0.14, 28), trimming, s * 0.78, 0, 0, head).rotation.z = Math.PI / 2;
    mesh(new CylinderGeometry(0.1, 0.1, 0.18, 24), metal, s * 0.79, 0, 0, head).rotation.z = Math.PI / 2;
  });
  mesh(new CylinderGeometry(0.025, 0.035, 0.26, 10), metal, 0, 0.64, 0, head);
  const lamp = ball(0.095, glow(C.coral), 0, 0.81, 0, head);
  const rings = [0, 1].map(() => mesh(new TorusGeometry(1, 0.02, 8, 48), glow(C.violet, { transparent: true, opacity: 0 }), 0, 0.46, -0.5, root));

  const arms = [-1, 1].map((s) => {
    const arm = new Group();
    arm.position.set(s * 0.52, -0.38, 0);
    mesh(new CapsuleGeometry(0.075, 0.3, 6, 14), metal, 0, -0.22, 0, arm);
    ball(0.135, shell, 0, -0.48, 0, arm);
    body.add(arm);
    return arm;
  });

  const now = { armL: 0.35, armR: 0.35, tilt: 0, turn: 0, nod: 0, mouth: 0 };
  function update(t, dt, s) {
    const state = s.state ?? "idle", point = s.point ?? 0;
    const happy = state === "happy", talk = state === "talking", listen = state === "listening", think = state === "thinking";
    const wave = happy ? 2.5 + Math.sin(t * 11) * 0.35 : 0;
    const goal = {
      armR: point > 0 ? 1.65 : wave || (talk ? 0.7 + Math.sin(t * 4) * 0.35 : think ? 2.3 : 0.35 + Math.sin(t * 1.6) * 0.08),
      armL: point < 0 ? 1.65 : talk ? 0.7 + Math.cos(t * 3.4) * 0.35 : 0.35 + Math.sin(t * 1.6 + 1) * 0.08,
      tilt: listen ? 0.2 : think ? -0.16 : happy ? Math.sin(t * 6) * 0.1 : Math.sin(t * 0.9) * 0.05,
      turn: point ? point * 0.5 : think ? 0.35 : Math.sin(t * 0.55) * 0.28,
      nod: listen ? 0.08 : think ? -0.18 : talk ? Math.sin(t * 5) * 0.05 : 0,
      mouth: talk ? speech(t) : 0,
    };
    for (const k in now) now[k] = damp(now[k], goal[k], k === "mouth" ? 30 : 9, dt);
    body.position.y = 0.12 + Math.sin(t * 1.9) * 0.07 + (happy ? Math.abs(Math.sin(t * 6)) * 0.12 : 0);
    body.rotation.z = Math.sin(t * 1.1) * 0.03;
    body.rotation.y = now.turn * 0.5;
    head.rotation.set(now.nod, now.turn * 0.6, now.tilt);
    arms[0].rotation.z = -now.armL;
    arms[1].rotation.z = now.armR;
    const open = blink(t, 0.4);
    eyes.forEach((e, i) => { e.visible = !happy; e.scale.y = Math.max(0.08, open) * (listen ? 1.2 : 1); e.position.x = (i ? 0.27 : -0.27) + now.turn * 0.09 + (think ? 0.05 : 0); e.position.y = think ? 0.14 : 0.08; });
    smiles.forEach((e) => (e.visible = happy));
    cheeks.forEach((c) => (c.visible = happy || talk));
    mouth.scale.set(1 + now.mouth * 2.6, 1 - now.mouth * 0.25, 1);
    lamp.material.color.set(listen ? C.cyan : think && Math.sin(t * 10) > 0 ? C.violet : C.coral);
    heart.scale.setScalar(1 + Math.max(0, Math.sin(t * 3.4)) * 0.14);
    jet.scale.y = 1 + Math.sin(t * 22) * 0.12;
    rings.forEach((r, i) => { const p = (t * 0.7 + i * 0.5) % 1; r.scale.setScalar(0.85 + p * 0.6); r.material.opacity = listen ? (1 - p) * 0.8 : 0; });
  }
  return { root, update };
}

/* ---------- people ---------- */
function makePerson({ skin, hair, cloth, trim, woman, seed, side }) {
  const root = new Group(), torso = new Group(), head = new Group();
  root.add(torso);
  torso.add(head);
  const S = mat(skin, { roughness: 0.7 }), H = mat(hair, { roughness: 0.6 }), K = mat(cloth, { roughness: 0.8 }), T = mat(trim, { roughness: 0.7 }), ink = mat("#221813", { roughness: 0.3 }), gold = mat("#e8b23a", { roughness: 0.25, metalness: 0.5 });
  const shoulder = woman ? 0.46 : 0.54;
  mesh(turned([[0.56, -1.3], [0.5, -0.8], [shoulder - 0.04, -0.4], [shoulder, -0.14], [shoulder - 0.12, 0.04], [0.2, 0.14], [0, 0.15]]), K, 0, 0, 0, torso).scale.z = 0.72;
  mesh(new CylinderGeometry(0.14, 0.17, 0.26, 20), S, 0, 0.2, 0, torso);
  if (woman) {
    const d = mesh(new TorusGeometry(0.4, 0.085, 12, 40), T, 0, -0.12, 0.02, torso); // dupatta
    d.rotation.set(1.25, 0.12, 0);
    d.scale.set(1.02, 0.9, 1.3);
    const end = mesh(new CapsuleGeometry(0.12, 0.62, 6, 18), T, side * -0.24, -0.6, 0.27, torso);
    end.scale.z = 0.35;
    end.rotation.set(-0.12, side * -0.35, 0);
  } else {
    [-1, 1].forEach((s) => { const c = mesh(new RoundedBoxGeometry(0.21, 0.12, 0.06, 3, 0.025), T, s * 0.1, 0.09, 0.24, torso); c.rotation.set(-0.5, 0, s * -0.55); });
    [-0.14, -0.38, -0.62].forEach((y) => ball(0.026, T, 0, y, 0.385 + (y < -0.5 ? 0.0 : 0), torso));
  }

  head.position.y = 0.78;
  const face = ball(0.52, S, 0, 0, 0, head);
  face.scale.set(0.95, 1.02, 0.93);
  [-1, 1].forEach((s) => ball(0.1, S, s * 0.5, -0.04, 0, head));
  ball(0.055, S, 0, -0.07, 0.5, head);
  const eyes = [-1, 1].map((s) => {
    const e = new Group();
    e.position.set(s * 0.185, 0.05, 0.435);
    const white = ball(0.105, mat("#ffffff", { roughness: 0.3 }), 0, 0, 0, e);
    white.scale.set(0.9, 1.1, 0.5);
    const pupil = ball(0.062, ink, 0, 0, 0.045, e);
    ball(0.02, glow("#ffffff"), 0.02, 0.028, 0.1, e);
    pupil.scale.z = 0.6;
    head.add(e);
    return e;
  });
  const brows = [-1, 1].map((s) => { const b = mesh(new CapsuleGeometry(0.022, woman ? 0.1 : 0.13, 4, 10), H, s * 0.19, 0.225, 0.455, head); b.rotation.z = Math.PI / 2 - s * 0.12; return b; });
  const smile = mesh(new TorusGeometry(0.11, 0.02, 8, 24, Math.PI * 0.8), mat("#8a3a30"), 0, -0.15, 0.462, head);
  smile.rotation.set(0.25, 0, Math.PI * 1.1);
  const mouth = ball(0.1, mat("#6e1f22"), 0, -0.23, 0.425, head);
  const tongue = ball(0.05, mat("#e07a72"), 0, -0.27, 0.45, head);

  const cap = mesh(new SphereGeometry(0.55, 32, 22, 0, Math.PI * 2, 0, Math.PI * 0.52), H, 0, 0.045, -0.035, head);
  cap.rotation.x = -0.42;
  if (woman) {
    ball(0.5, H, 0, -0.02, -0.11, head).scale.set(1.04, 1.08, 0.9);
    ball(0.2, H, 0, 0.22, -0.6, head);
    mesh(new TorusGeometry(0.16, 0.05, 10, 24), mat("#fff3dc"), 0, 0.2, -0.52, head); // jasmine
    ball(0.03, mat(C.coral), 0, 0.2, 0.495, head); // bindi
    [-1, 1].forEach((s) => { ball(0.04, gold, s * 0.53, -0.16, 0.03, head); mesh(new CylinderGeometry(0.02, 0.065, 0.08, 16), gold, s * 0.53, -0.24, 0.03, head); });
  } else {
    ball(0.5, H, 0, 0.03, -0.09, head).scale.set(1.04, 1.04, 0.9);
    [[-0.22, 0.44, 0.2, 0.2], [0.02, 0.5, 0.2, 0.22], [0.24, 0.43, 0.18, 0.18]].forEach(([x, y, z, r]) => ball(r, H, x, y, z, head));
    [-1, 1].forEach((s) => { const m = mesh(new CapsuleGeometry(0.03, 0.1, 4, 10), H, s * 0.07, -0.145, 0.485, head); m.rotation.z = Math.PI / 2 + s * 0.2; });
  }

  const arms = [-1, 1].map((s) => {
    const upper = new Group(), lower = new Group();
    upper.position.set(s * (shoulder - 0.05), -0.12, 0.04);
    mesh(new CapsuleGeometry(0.115, 0.32, 6, 14), K, 0, -0.2, 0, upper);
    lower.position.y = -0.42;
    mesh(new CapsuleGeometry(0.08, 0.26, 6, 14), S, 0, -0.18, 0, lower);
    if (woman) mesh(new TorusGeometry(0.085, 0.018, 8, 20), gold, 0, -0.27, 0, lower).rotation.x = Math.PI / 2;
    ball(0.105, S, 0, -0.4, 0, lower);
    upper.add(lower);
    torso.add(upper);
    return { upper, lower };
  });

  const now = { mouth: 0, nod: 0, tilt: 0, lean: 0, lift: [0, 0], brow: 0 };
  function update(t, dt, mode) {
    const talk = mode === "talking", listen = mode === "listening", hear = mode === "hearing";
    now.mouth = damp(now.mouth, talk ? speech(t + seed) : 0, 28, dt);
    now.nod = damp(now.nod, hear ? 0.07 + Math.sin(t * 5.5) * 0.1 : talk ? Math.sin(t * 4.3) * 0.05 : listen ? 0.05 : Math.sin(t * 0.9 + seed) * 0.02, 10, dt);
    now.tilt = damp(now.tilt, listen ? side * -0.13 : talk ? Math.sin(t * 2.1) * 0.07 : Math.sin(t * 0.7 + seed) * 0.03, 6, dt);
    now.lean = damp(now.lean, listen || hear ? 0.07 : talk ? 0.035 : 0, 5, dt);
    now.brow = damp(now.brow, talk ? 0.03 + Math.sin(t * 2.7) * 0.02 : hear ? 0.045 : 0, 8, dt);
    torso.rotation.x = now.lean;
    torso.scale.y = 1 + Math.sin(t * 1.7 + seed) * 0.006;
    head.rotation.set(now.nod, 0, now.tilt);
    const open = blink(t, seed);
    eyes.forEach((e) => (e.scale.y = Math.max(0.07, open)));
    brows.forEach((b) => (b.position.y = 0.225 + now.brow));
    mouth.scale.set(0.95 - now.mouth * 0.2, Math.max(0.05, now.mouth * 0.95), 0.6);
    mouth.visible = now.mouth > 0.06;
    tongue.visible = now.mouth > 0.4;
    smile.visible = !mouth.visible;
    arms.forEach(({ upper, lower }, i) => {
      const s = i ? 1 : -1;
      now.lift[i] = damp(now.lift[i], talk ? 0.75 + Math.sin(t * 3.1 + i * 2) * 0.3 : 0.12, 6, dt);
      const k = now.lift[i];
      upper.rotation.set(-0.12 - k * 0.45, 0, s * (0.16 + k * 0.12));
      lower.rotation.set(-0.35 - k * 1.5, 0, s * -0.3 * k);
    });
  }
  return { root, update };
}

function glyph(text) {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const g = c.getContext("2d");
  g.fillStyle = C.pale; g.strokeStyle = C.ink; g.lineWidth = 6;
  g.beginPath(); g.arc(48, 48, 42, 0, 7); g.fill(); g.stroke();
  g.fillStyle = C.ink; g.font = "bold 46px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, 48, 51);
  return new CanvasTexture(c);
}

function makePeople() {
  const root = new Group();
  const left = makePerson({ skin: "#b97a50", hair: "#1d1512", cloth: "#5a55d6", trim: "#a8f0dd", woman: true, seed: 0.3, side: -1 });
  const right = makePerson({ skin: "#8f5a38", hair: "#17110f", cloth: "#0e8f80", trim: "#f4efe4", woman: false, seed: 1.9, side: 1 });
  left.root.position.set(-1.18, 0, 0);
  left.root.rotation.y = 0.62;
  right.root.position.set(1.18, 0.06, 0);
  right.root.rotation.y = -0.62;
  root.add(left.root, right.root);

  // The tea table between them.
  const wood = mat("#c3cef2"), tea = mat("#b5713a"), glass = mat("#e9f3ef", { transparent: true, opacity: 0.55, roughness: 0.1 });
  const table = mesh(new CylinderGeometry(0.95, 0.95, 0.09, 48), wood, 0, -0.98, 0.75, root);
  mesh(new TorusGeometry(0.95, 0.045, 10, 60), mat("#7c8bd0"), 0, 0, 0, table).rotation.x = Math.PI / 2;
  [-0.36, 0.36].forEach((x) => { mesh(new CylinderGeometry(0.1, 0.075, 0.2, 20), tea, x, 0.15, 0, table); mesh(new CylinderGeometry(0.125, 0.09, 0.3, 20), glass, x, 0.19, 0, table); });
  const steam = [0, 1, 2, 3].map((i) => ball(0.05, glow("#ffffff", { transparent: true, opacity: 0 }), i < 2 ? -0.36 : 0.36, -0.5, 0.75, root));
  const bulbs = Array.from({ length: 9 }, (_, i) => { const x = (i - 4) * 0.72; return ball(0.06, glow([C.violet, C.coral, C.cyan][i % 3]), x, 1.72 + x * x * 0.035, -0.9, root); });

  const letters = { ta: "அஆகதம", hi: "अआकतम", en: "Aabeh", auto: "?அAअ" };
  const cache = {};
  const tex = (lang, i) => { const set = Array.from(letters[lang] ?? letters.en), ch = set[i % set.length]; return (cache[ch] ??= glyph(ch)); };
  const flying = [0, 1, 2, 3, 4].map(() => { const s = new Sprite(new SpriteMaterial({ transparent: true, depthTest: false })); s.visible = false; root.add(s); return s; });

  function update(t, dt, s) {
    // phase: idle | listening (speaker talks) | thinking (translating) | speaking (the translation plays)
    const phase = s.phase ?? "idle", from = s.speaker === "right" ? "right" : "left";
    const mode = (who) => (phase === "idle" ? "idle" : phase === "listening" ? (who === from ? "talking" : "listening") : phase === "thinking" ? "listening" : who === from ? "talking" : "hearing");
    left.update(t, dt, mode("left"));
    right.update(t, dt, mode("right"));
    const fly = phase === "thinking" || phase === "speaking", dir = from === "left" ? 1 : -1;
    flying.forEach((f, i) => {
      const p = (t * 0.42 + i / flying.length) % 1;
      f.visible = fly;
      if (!fly) return;
      f.material.map = tex(p < 0.5 ? s.from : s.to, i);
      f.material.opacity = Math.min(1, p * 6, (1 - p) * 6);
      f.position.set(dir * (-0.78 + p * 1.56), 0.62 + Math.sin(p * Math.PI) * 0.72, 0.9);
      f.scale.setScalar(0.2 + Math.sin(p * Math.PI) * 0.12);
    });
    steam.forEach((m, i) => { const p = (t * 0.35 + i * 0.5) % 1; m.position.y = -0.62 + p * 0.45; m.position.x = (i < 2 ? -0.36 : 0.36) + Math.sin(t * 2 + i) * 0.03; m.scale.setScalar(0.5 + p); m.material.opacity = (1 - p) * 0.35; });
    bulbs.forEach((b, i) => b.scale.setScalar(1 + Math.sin(t * 2.4 + i) * 0.12));
  }
  return { root, update };
}

/* ---------- stage ---------- */
const FRAME = 1000 / 30;
let state = { kind: "robot" }, current = null, currentKind = "", last = 0, clock = null, time = 0;

function start() {
  const canvas = document.getElementById("c");
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  } catch {
    tell({ type: "unsupported" });
    return;
  }
  canvas.addEventListener("webglcontextlost", () => tell({ type: "unsupported" }));
  const scene = new Scene(), camera = new PerspectiveCamera(30, 1, 0.1, 50);
  scene.add(new HemisphereLight("#f2f5ff", "#8f9ccb", 2.1), new AmbientLight("#ffffff", 0.35));
  const key = new DirectionalLight("#ffffff", 2.4);
  key.position.set(2.5, 4, 5);
  const rim = new DirectionalLight(new Color("#8fb4ff"), 1.6);
  rim.position.set(-3, 2.5, -4);
  scene.add(key, rim);
  clock = new Clock();

  function frameCamera() {
    const w = window.innerWidth || 1, h = window.innerHeight || 1, aspect = w / h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const [needW, needH, y] = currentKind === "people" ? [3.9, 2.75, 0.32] : [2.5, 3.1, -0.02];
    const half = Math.tan((camera.fov * Math.PI) / 360);
    camera.aspect = aspect;
    camera.position.set(0, y + 0.12, Math.max(needH / 2 / half, needW / 2 / half / aspect) + 0.5);
    camera.lookAt(0, y, 0);
    camera.updateProjectionMatrix();
  }
  function draw(now) {
    requestAnimationFrame(draw);
    if (now - last < FRAME - 2) return;
    last = now;
    const dt = Math.min(clock.getDelta(), 0.1);
    if (state.paused) return;
    if (state.kind !== currentKind) {
      if (current) scene.remove(current.root);
      currentKind = state.kind;
      current = currentKind === "people" ? makePeople() : makeRobot();
      scene.add(current.root);
      frameCamera();
    }
    // Reduced motion: time stands still, so only the pose for the current state changes.
    if (!state.reduced) time += dt;
    current.update(time, dt, state);
    renderer.render(scene, camera);
  }
  window.addEventListener("resize", frameCamera);
  requestAnimationFrame(draw);
  tell({ type: "ready" });
}

window.asta = { set: (next) => { state = { ...state, ...next }; } };
if (window.ASTA_INITIAL) window.asta.set(window.ASTA_INITIAL);
start();
