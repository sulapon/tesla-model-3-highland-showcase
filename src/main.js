import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PART_INFO, CATEGORIES, LEVEL_LABELS } from './parts.js';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const loading = $('loading');
const loadText = $('loadText');
const partsDialog = $('partsDialog');
const controlsDialog = $('controlsDialog');
const specsDialog = $('specsDialog');
const infoCard = $('infoCard');
const selectionBox = new THREE.Box3();
const pointer = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const clock = new THREE.Clock();
const parts = new Map();
const paintMaterials = new Set();
const lightMaterials = new Set();
const exteriorKeys = new Set(['body', 'hood', 'trunk_lid', 'front_bumper', 'rear_bumper', 'front_intake', 'rear_diffuser', 'underbody_aero', 'pillars', 'roof_glass', 'windshield', 'rear_glass', 'door_fl', 'door_fr', 'door_rl', 'door_rr', 'mirror_left', 'mirror_right', 'headlight_left', 'headlight_right', 'taillight_left', 'taillight_right', 'front_plate', 'rear_plate', 'charge_port']);
const pivots = {
  door_fl: { hinge: [0.96, 0.66, -0.89], axis: 'y', open: -1.12 },
  door_fr: { hinge: [0.96, 0.66, 0.89], axis: 'y', open: 1.12 },
  door_rl: { hinge: [-0.07, 0.66, -0.89], axis: 'y', open: -1.08 },
  door_rr: { hinge: [-0.07, 0.66, 0.89], axis: 'y', open: 1.08 },
  hood: { hinge: [0.90, 1.00, 0], axis: 'z', open: 0.93 },
  trunk_lid: { hinge: [-1.62, 1.02, 0], axis: 'z', open: -0.92 },
};
const state = {
  ready: false, selected: null, isolated: false, xray: false, lights: true,
  autoRotate: false, dimensions: false, doors: false, hood: false, trunk: false,
  explode: 0, explodeCurrent: 0, category: '全部', search: '', view: 'home', paint: 'pearl',
};
let scene, camera, renderer, controls, root, ground, grid, selectionHelper, dimensionGroup;
let worldBox = new THREE.Box3(new THREE.Vector3(-2.36, 0, -1.0445), new THREE.Vector3(2.36, 1.442, 1.0445));
let down = null;

function showError(error) {
  console.error(error);
  loading.classList.remove('done');
  loadText.textContent = '無法啟動 3D 展示：' + (error?.message || String(error));
  loading.classList.add('error');
  window.__teslaError = String(error?.stack || error);
}

function materialList(node) {
  const result = [];
  node.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) result.push(material);
  });
  return result;
}

function prepareMaterial(material, key) {
  const m = material.clone();
  m.userData.base = {
    opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite,
    emissive: m.emissive?.clone() || new THREE.Color(0, 0, 0),
    emissiveIntensity: m.emissiveIntensity ?? 1,
  };
  if (m.name === 'paint') paintMaterials.add(m);
  if (['headlight', 'drl', 'taillight', 'tail_signature'].includes(m.name)) lightMaterials.add(m);
  return m;
}

function triangleCount(node) {
  let count = 0;
  node.traverse((o) => {
    if (!o.isMesh) return;
    count += Math.round((o.geometry.index?.count || o.geometry.attributes.position.count) / 3);
  });
  return count;
}

function explodeDirection(key, center) {
  if (key === 'battery_pack' || key === 'underbody_aero') return new THREE.Vector3(0, -0.8, 0);
  if (key.includes('suspension') || key.includes('drive_unit')) return new THREE.Vector3(center.x > 0 ? 0.35 : -0.35, -0.65, 0).normalize();
  if (PART_INFO[key].cat === '內裝') return new THREE.Vector3(center.x * 0.12, 1, center.z * 0.2).normalize();
  if (key.startsWith('wheel_') || key.startsWith('brake_')) return new THREE.Vector3(center.x > 0 ? 0.18 : -0.18, 0.05, Math.sign(center.z)).normalize();
  const dir = center.clone().sub(new THREE.Vector3(0, 0.72, 0));
  dir.y *= 0.65;
  return dir.lengthSq() > 0.001 ? dir.normalize() : new THREE.Vector3(0, 1, 0);
}

function setupPart(node) {
  const key = node.name;
  const info = PART_INFO[key];
  if (!info) return;
  node.userData.partKey = key;
  node.traverse((o) => {
    o.userData.partKey = key;
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.material = Array.isArray(o.material)
        ? o.material.map((m) => prepareMaterial(m, key))
        : prepareMaterial(o.material, key);
    }
  });
  const triangles = triangleCount(node);
  let assembly = node;
  if (pivots[key]) {
    const hinge = new THREE.Vector3(...pivots[key].hinge);
    root.remove(node);
    assembly = new THREE.Group();
    assembly.name = key + '_pivot';
    assembly.userData.partKey = key;
    assembly.position.copy(hinge);
    root.add(assembly);
    assembly.add(node);
    node.position.copy(hinge).multiplyScalar(-1);
  }
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(assembly);
  const center = box.getCenter(new THREE.Vector3());
  const part = {
    key, info, node: assembly, mesh: node, triangles, box, center,
    origPos: assembly.position.clone(), dir: explodeDirection(key, center),
    materials: materialList(assembly),
  };
  parts.set(key, part);
}

function applyMaterials() {
  for (const [key, part] of parts) {
    part.node.visible = !state.isolated || key === state.selected;
    for (const m of part.materials) {
      const b = m.userData.base;
      let opacity = b.opacity;
      let transparent = b.transparent;
      if (state.xray && exteriorKeys.has(key) && key !== state.selected) {
        opacity = Math.min(opacity, 0.14);
        transparent = true;
      }
      if (state.selected && key !== state.selected) {
        opacity = Math.min(opacity, 0.095);
        transparent = true;
      }
      m.opacity = opacity;
      m.transparent = transparent;
      m.depthWrite = opacity < 0.55 ? false : b.depthWrite;
      if (m.emissive) {
        m.emissive.copy(b.emissive);
        m.emissiveIntensity = b.emissiveIntensity;
        if (lightMaterials.has(m) && !state.lights) m.emissiveIntensity = 0.025;
        if (key === state.selected) {
          m.emissive.lerp(new THREE.Color(0x31d9ff), 0.55);
          m.emissiveIntensity = Math.max(0.7, b.emissiveIntensity);
        }
      }
      m.needsUpdate = true;
    }
  }
  if (selectionHelper) selectionHelper.visible = Boolean(state.selected);
  $('isolateBtn').textContent = state.isolated ? '顯示全車' : '隔離部件';
  $('xrayToggle').checked = state.xray;
  $('lightsToggle').checked = state.lights;
  $('dimensionsToggle').checked = state.dimensions;
  $('rotateToggle').checked = state.autoRotate;
  $('hoodToggle').checked = state.hood;
  $('trunkToggle').checked = state.trunk;
  $('doorBtn').classList.toggle('active', state.doors);
  $('doorBtn').setAttribute('aria-pressed', String(state.doors));
  if (dimensionGroup) dimensionGroup.visible = state.dimensions;
}

function formatNumber(n) { return Math.round(n).toLocaleString('zh-TW'); }

function renderInfo() {
  const part = parts.get(state.selected);
  if (!part) return;
  const size = part.box.getSize(new THREE.Vector3());
  $('partName').textContent = part.info.name;
  $('partCategory').textContent = part.info.cat;
  const badge = $('partLevel');
  badge.textContent = LEVEL_LABELS[part.info.level];
  badge.className = 'badge ' + part.info.level;
  $('partDesc').textContent = part.info.desc;
  $('partSpecs').replaceChildren();
  const rows = [
    `模型包絡 ${formatNumber(size.x * 1000)} × ${formatNumber(size.z * 1000)} × ${formatNumber(size.y * 1000)} mm（長×寬×高）`,
    `${formatNumber(part.triangles)} 個三角面`,
    ...part.info.specs,
  ];
  for (const text of rows) {
    const li = document.createElement('li');
    li.textContent = text;
    $('partSpecs').append(li);
  }
  infoCard.hidden = false;
  updateViewOffset();
  $('live').textContent = '已選取' + part.info.name;
}

function selectPart(key, focus = false) {
  if (!parts.has(key)) return;
  state.selected = key;
  state.isolated = false;
  applyMaterials();
  renderInfo();
  renderPartsList();
  if (focus) focusSelected();
}

function clearSelection() {
  state.selected = null;
  state.isolated = false;
  infoCard.hidden = true;
  if (selectionHelper) selectionHelper.visible = false;
  camera?.clearViewOffset();
  applyMaterials();
  renderPartsList();
}

function fitDistance(radius) {
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
  return radius / Math.sin(Math.min(vFov, hFov) / 2) * 1.12;
}

function focusSelected() {
  const part = parts.get(state.selected);
  if (!part) return;
  const box = new THREE.Box3().setFromObject(part.node);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const direction = camera.position.clone().sub(controls.target).normalize();
  if (direction.lengthSq() < 0.01) direction.set(1, 0.4, 1).normalize();
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).add(direction.multiplyScalar(Math.max(0.65, fitDistance(Math.max(0.12, sphere.radius)))));
  controls.update();
}

function setView(view = 'home') {
  state.view = view;
  const directions = {
    home: [0.72, 0.42, 0.78], front: [1, 0.26, 0.03], side: [0.03, 0.25, 1],
    rear: [-1, 0.28, 0.03], top: [0.02, 1, 0.02], interior: [0.65, 0.48, 1], chassis: [0.7, -0.65, 0.8],
  };
  if (view === 'interior') state.xray = true;
  if (view === 'chassis') state.xray = true;
  ground.visible = view !== 'chassis';
  grid.visible = view !== 'chassis';
  const target = view === 'interior' ? new THREE.Vector3(0, 0.9, 0) : new THREE.Vector3(0, 0.72, 0);
  const radius = view === 'interior' ? 1.45 : 2.52;
  controls.target.copy(target);
  camera.position.copy(target).add(new THREE.Vector3(...(directions[view] || directions.home)).normalize().multiplyScalar(fitDistance(radius)));
  controls.update();
  applyMaterials();
}

function updateViewOffset() {
  if (!camera || infoCard.hidden || innerWidth > 760) return;
  const height = Math.min(190, infoCard.getBoundingClientRect().height * 0.52);
  camera.setViewOffset(innerWidth, innerHeight, 0, height, innerWidth, innerHeight);
}

function renderPartsList() {
  const list = $('partsList');
  if (!list) return;
  list.replaceChildren();
  const query = state.search.trim().toLowerCase();
  let count = 0;
  for (const [key, part] of parts) {
    const info = part.info;
    if (state.category !== '全部' && info.cat !== state.category) continue;
    if (query && !(info.name + info.cat + key).toLowerCase().includes(query)) continue;
    count++;
  const button = document.createElement('button');
    button.type = 'button';
    button.className = 'part-row' + (key === state.selected ? ' selected' : '');
    button.dataset.key = key;
    button.innerHTML = `<span class="part-row-main"><strong>${info.name}</strong><small>${info.cat} · ${formatNumber(part.triangles)} 面</small></span><span class="mini-badge ${info.level}">${LEVEL_LABELS[info.level]}</span>`;
    button.addEventListener('click', () => {
      partsDialog.close();
      selectPart(key, true);
    });
    list.append(button);
  }
  $('resultCount').textContent = `${count} / ${parts.size} 件`;
  $('emptyParts').hidden = count !== 0;
}

function makeLabel(text) {
  const c = document.createElement('canvas');
  c.width = 768; c.height = 144;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(5,12,18,.88)';
  ctx.roundRect(4, 4, 760, 136, 28);
  ctx.fill();
  ctx.strokeStyle = '#4de2ff'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#effbff'; ctx.font = '700 48px system-ui';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 384, 74);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(1.35, 0.253, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function addDimension(a, b, text, labelPos) {
  const geometry = new THREE.BufferGeometry().setFromPoints([a, b]);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x4de2ff, depthTest: false, transparent: true, opacity: 0.95 }));
  line.renderOrder = 19;
  dimensionGroup.add(line);
  const label = makeLabel(text);
  label.position.copy(labelPos || a.clone().lerp(b, 0.5));
  dimensionGroup.add(label);
}

function buildDimensions() {
  dimensionGroup = new THREE.Group();
  addDimension(new THREE.Vector3(-2.36, 0.05, 1.32), new THREE.Vector3(2.36, 0.05, 1.32), '全長 4,720 mm', new THREE.Vector3(0, 0.16, 1.32));
  addDimension(new THREE.Vector3(0, 0.08, -1.0445), new THREE.Vector3(0, 0.08, 1.0445), '含鏡總寬 2,089 mm', new THREE.Vector3(0, 0.18, 0));
  addDimension(new THREE.Vector3(-2.58, 0, 0), new THREE.Vector3(-2.58, 1.442, 0), '總高 1,442 mm', new THREE.Vector3(-2.58, 0.78, 0));
  addDimension(new THREE.Vector3(-1.383, 0.34, -1.12), new THREE.Vector3(1.492, 0.34, -1.12), '軸距 2,875 mm', new THREE.Vector3(0.05, 0.48, -1.12));
  dimensionGroup.visible = false;
  scene.add(dimensionGroup);
}

function setPaint(name) {
  const colors = {
    pearl: 0xd1dbe2, red: 0x9b0716, blue: 0x123d70, black: 0x11151b, silver: 0x777f87,
  };
  state.paint = name;
  for (const m of paintMaterials) m.color.setHex(colors[name]);
  document.querySelectorAll('[data-paint]').forEach((b) => b.classList.toggle('selected', b.dataset.paint === name));
}

function openDialog(dialog, section) {
  if (!dialog.open) dialog.showModal();
  if (section) requestAnimationFrame(() => $(section)?.scrollIntoView({ block: 'start', behavior: 'instant' }));
}

function bindUI() {
  $('partsBtn').addEventListener('click', () => openDialog(partsDialog));
  $('specsBtn').addEventListener('click', () => openDialog(specsDialog));
  $('colorBtn').addEventListener('click', () => openDialog(controlsDialog, 'colorSection'));
  $('viewBtn').addEventListener('click', () => openDialog(controlsDialog, 'viewSection'));
  $('settingsBtn').addEventListener('click', () => openDialog(controlsDialog, 'motionSection'));
  $('closeInfo').addEventListener('click', clearSelection);
  $('focusBtn').addEventListener('click', focusSelected);
  $('isolateBtn').addEventListener('click', () => {
    if (!state.selected) return;
    state.isolated = !state.isolated;
    applyMaterials();
  });
  $('explodeBtn').addEventListener('click', () => {
    $('explodePanel').hidden = !$('explodePanel').hidden;
    $('explodeBtn').classList.toggle('active', !$('explodePanel').hidden);
  });
  $('explodeRange').addEventListener('input', (e) => {
    state.explode = Number(e.target.value) / 100;
    $('explodeValue').textContent = e.target.value + '%';
  });
  $('doorBtn').addEventListener('click', () => { state.doors = !state.doors; applyMaterials(); });
  $('rotateBtn').addEventListener('click', () => { state.autoRotate = !state.autoRotate; applyMaterials(); });
  $('resetBtn').addEventListener('click', resetAll);
  $('partSearch').addEventListener('input', (e) => { state.search = e.target.value; renderPartsList(); });
  $('categoryChips').addEventListener('click', (e) => {
    const button = e.target.closest('[data-category]');
    if (!button) return;
    state.category = button.dataset.category;
    document.querySelectorAll('[data-category]').forEach((b) => b.classList.toggle('selected', b === button));
    renderPartsList();
  });
  document.querySelectorAll('[data-paint]').forEach((b) => b.addEventListener('click', () => setPaint(b.dataset.paint)));
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    controlsDialog.close();
    clearSelection();
    setView(b.dataset.view);
  }));
  $('hoodToggle').addEventListener('change', (e) => { state.hood = e.target.checked; });
  $('trunkToggle').addEventListener('change', (e) => { state.trunk = e.target.checked; });
  $('xrayToggle').addEventListener('change', (e) => { state.xray = e.target.checked; applyMaterials(); });
  $('lightsToggle').addEventListener('change', (e) => { state.lights = e.target.checked; applyMaterials(); });
  $('dimensionsToggle').addEventListener('change', (e) => { state.dimensions = e.target.checked; applyMaterials(); });
  $('rotateToggle').addEventListener('change', (e) => { state.autoRotate = e.target.checked; applyMaterials(); });
  $('closeExplode').addEventListener('click', () => {
    state.explode = 0; $('explodeRange').value = 0; $('explodeValue').textContent = '0%';
  });
  for (const dialog of [partsDialog, controlsDialog, specsDialog]) {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
      dialog.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e)) dialog.close(); });
    }
  }
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, time: performance.now(), id: e.pointerId }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || down.id !== e.pointerId || !state.ready) return;
    const distance = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const elapsed = performance.now() - down.time;
    down = null;
    if (distance > (e.pointerType === 'touch' ? 12 : 6) || elapsed > 600) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(root, true);
    let key = null;
    for (const hit of hits) {
      let object = hit.object;
      let visible = true;
      let cursor = object;
      while (cursor) { if (!cursor.visible) visible = false; cursor = cursor.parent; }
      while (object && !object.userData.partKey) object = object.parent;
      const candidate = object?.userData.partKey;
      if (!visible || !candidate || (state.isolated && candidate !== state.selected)) continue;
      const materials = materialList(parts.get(candidate).node);
      if (materials.every((m) => m.opacity < 0.05)) continue;
      key = candidate; break;
    }
    if (key) selectPart(key);
    else clearSelection();
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) clearSelection();
    if (e.key.toLowerCase() === 'r' && !document.querySelector('dialog[open]')) resetAll();
  });
  window.addEventListener('resize', onResize);
}

function resetAll() {
  state.selected = null; state.isolated = false; state.xray = false; state.lights = true;
  state.doors = false; state.hood = false; state.trunk = false; state.dimensions = false;
  state.explode = 0; state.autoRotate = false;
  $('explodeRange').value = 0; $('explodeValue').textContent = '0%';
  infoCard.hidden = true; camera.clearViewOffset();
  setPaint('pearl');
  setView('home');
}

function onResize() {
  if (!renderer || !camera) return;
  const width = innerWidth, height = innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  updateViewOffset();
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  const blend = 1 - Math.exp(-dt * 8);
  state.explodeCurrent = THREE.MathUtils.lerp(state.explodeCurrent, state.explode, blend);
  for (const [key, part] of parts) {
    const target = part.origPos.clone().addScaledVector(part.dir, state.explodeCurrent * 2.35);
    part.node.position.lerp(target, blend);
    const pivot = pivots[key];
    if (pivot) {
      const enabled = key === 'hood' ? state.hood : key === 'trunk_lid' ? state.trunk : state.doors;
      const angle = enabled ? pivot.open : 0;
      part.node.rotation[pivot.axis] = THREE.MathUtils.lerp(part.node.rotation[pivot.axis], angle, blend);
    }
  }
  if (state.selected && parts.has(state.selected)) {
    selectionBox.setFromObject(parts.get(state.selected).node).expandByScalar(0.018);
    selectionHelper.box.copy(selectionBox);
  }
  controls.autoRotate = state.autoRotate && !state.selected && !document.querySelector('dialog[open]');
  controls.update();
  renderer.render(scene, camera);
}

async function init() {
  bindUI();
  for (const category of CATEGORIES) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = category; button.dataset.category = category;
    button.classList.toggle('selected', category === '全部');
    $('categoryChips').append(button);
  }
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x080b10);
  scene.fog = new THREE.Fog(0x080b10, 18, 42);
  camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.02, 100);
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.minDistance = 0.18;
  controls.maxDistance = 40;
  controls.maxPolarAngle = Math.PI * 0.92;
  controls.autoRotateSpeed = 0.65;
  controls.target.set(0, 0.72, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight(0xd9edff, 0x19222b, 2.2));
  const keyLight = new THREE.DirectionalLight(0xffffff, 4.2);
  keyLight.position.set(4, 7, 5); keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -5; keyLight.shadow.camera.right = 5;
  keyLight.shadow.camera.top = 5; keyLight.shadow.camera.bottom = -5;
  keyLight.shadow.bias = -0.0004;
  scene.add(keyLight);
  const rim = new THREE.DirectionalLight(0x78bfff, 2.3); rim.position.set(-5, 3, -4); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffe3cf, 1.3); fill.position.set(-2, 2, 5); scene.add(fill);
  ground = new THREE.Mesh(new THREE.CircleGeometry(7, 96), new THREE.MeshStandardMaterial({ color: 0x111820, roughness: 0.86, metalness: 0.12 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.009; ground.receiveShadow = true; scene.add(ground);
  grid = new THREE.GridHelper(14, 28, 0x28404d, 0x182630); grid.position.y = -0.004; scene.add(grid);
  buildDimensions();
  onResize();
  setView('home');
  animate();
  loadText.textContent = '正在解析 52 個部件與材質…';
  const binary = atob(window.__GLB_BASE64__);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '');
  root = gltf.scene;
  scene.add(root);
  for (const node of [...root.children]) setupPart(node);
  if (parts.size !== 52) throw new Error(`模型部件數 ${parts.size}，預期 52`);
  worldBox = new THREE.Box3().setFromObject(root);
  selectionHelper = new THREE.Box3Helper(selectionBox, 0x4de2ff);
  selectionHelper.material.depthTest = false;
  selectionHelper.renderOrder = 30;
  selectionHelper.visible = false;
  scene.add(selectionHelper);
  state.ready = true;
  $('partCount').textContent = `${parts.size} 部件`;
  $('triangleCount').textContent = `${formatNumber([...parts.values()].reduce((n, p) => n + p.triangles, 0))} 三角面`;
  renderPartsList();
  applyMaterials();
  setView('home');
  loading.classList.add('done');
  setTimeout(() => { loading.hidden = true; }, 350);
  window.__tesla = {
    ready: true, scene, camera, renderer, controls, root, parts, state, worldBox,
    selectPart, clearSelection, setView, resetAll,
    projectPart(key) {
      const part = parts.get(key);
      if (!part) return null;
      const p = new THREE.Box3().setFromObject(part.node).getCenter(new THREE.Vector3()).project(camera);
      return { x: (p.x + 1) * innerWidth / 2, y: (1 - p.y) * innerHeight / 2 };
    },
    projectWorld() {
      const points = [];
      for (const x of [worldBox.min.x, worldBox.max.x]) for (const y of [worldBox.min.y, worldBox.max.y]) for (const z of [worldBox.min.z, worldBox.max.z]) {
        const p = new THREE.Vector3(x, y, z).project(camera);
        points.push({ x: (p.x + 1) * innerWidth / 2, y: (1 - p.y) * innerHeight / 2 });
      }
      return points;
    },
  };
}

init().catch(showError);
