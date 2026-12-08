/**
 * Bodymath Muscle Map viewer — vanilla Three.js ES module.
 * Viewer only: score, rounds, answer timing and account state belong to the host.
 * Three.js r180 (0.180.0) is used by the companion demo.
 * SPDX-License-Identifier: MIT
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const COLORS = {
  neutral: '#cfc9d0', context: '#ded9dd', hover: '#b8acd0',
  selected: '#a497ca', correct: '#a7d4bd', wrong: '#e7a79e', revealed: '#b5a5de'
};
const HIDDEN_NAME = /(?:^|[\s_/-])(skeleton|skeletal|bones?|organs?|vessels?|nerves?|skull|brain|heart|lungs?|liver|kidneys?|uterus|genitals?)(?:$|[\s_/-])/i;
const effectiveVisible = object => {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
};

function disposeTree(root) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  root?.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    for (const material of [].concat(node.material || [])) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) { texture.source?.data?.close?.(); texture.dispose(); }
  for (const material of materials) material.dispose();
}

export class BodymathMuscleViewer {
  constructor(container, options = {}) {
    if (!(container instanceof HTMLElement)) throw new TypeError('Viewer needs an HTML container.');
    this.container = container;
    this.options = options;
    this.mapping = options.mapping || { models: {}, layers: {} };
    this.modelURLs = options.modelURLs || {};
    this.layer = 'surface';
    this.model = null;
    this.question = null;
    this.root = null;
    this.meshes = [];
    this.targets = new Map();
    this.visibleTargetIds = new Set();
    this.visibleTargetSamples = new Map();
    this.visibilityDirty = true;
    this.states = new Map();
    this.pointers = new Map();
    this.gesture = null;
    this.loading = false;
    this.enabled = true;
    this.disposed = false;
    this.requestToken = 0;
    this.raf = 0;
    this.cleanup = [];
    this.height = 1.8;
    this.boundsCenter = new THREE.Vector3(0, .9, 0);
    this.raycaster = new THREE.Raycaster();
    this.pointerNDC = new THREE.Vector2();
    this.container.classList.add('bm-muscle-viewer');
    this.viewport = document.createElement('div');
    this.viewport.className = 'bm-muscle-viewport';
    this.container.append(this.viewport);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(options.background || '#f0efea');
    this.camera = new THREE.PerspectiveCamera(34, 1, .01, 100);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, options.maxPixelRatio || 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.canvas = this.renderer.domElement;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Rotatable ceramic anatomy model. Use the view controls or arrow keys to rotate.');
    this.canvas.style.touchAction = 'none';
    this.viewport.append(this.canvas);
    this.scene.add(new THREE.HemisphereLight('#faf7f1', '#8f879b', 1.3));
    const key = new THREE.DirectionalLight('#fff6ee', 1.7); key.position.set(-3, 4, 5); this.scene.add(key);
    const fill = new THREE.DirectionalLight('#dcdcf1', .65); fill.position.set(3, 2, -3); this.scene.add(fill);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.minPolarAngle = this.controls.maxPolarAngle = Math.PI / 2;
    this.controls.enableDamping = false; // avoids a stale moving surface at pointer-up.
    this.controls.screenSpacePanning = true;
    this.controls.rotateSpeed = .65;
    this.controls.zoomSpeed = .85;
    this.controls.panSpeed = .8;
    this.controls.touches.ONE = THREE.TOUCH.ROTATE;
    this.controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    this.controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.DOLLY;
    this.controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
    const change = () => { this.clampPan(); this.visibilityDirty = true; this.requestRender(); this.options.onViewChange?.(this.getView()); };
    this.controls.addEventListener('change', change);
    this.cleanup.push(() => this.controls.removeEventListener('change', change));
    this.loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    this.addControls();
    this.bindInput();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.viewport);
    this.resize();
  }

  listen(target, name, fn, options) {
    target.addEventListener(name, fn, options);
    this.cleanup.push(() => target.removeEventListener(name, fn, options));
  }

  addControls() {
    this.toolbar = document.createElement('div');
    this.toolbar.className = 'bm-muscle-controls';
    this.toolbar.setAttribute('role', 'group');
    this.toolbar.setAttribute('aria-label', 'Model view controls');
    const items = [
      ['↶', 'Rotate left', () => this.rotate(-Math.PI / 12)],
      ['↷', 'Rotate right', () => this.rotate(Math.PI / 12)],
      ['−', 'Zoom out', () => this.zoom(1.2)], ['+', 'Zoom in', () => this.zoom(1 / 1.2)],
      ['←', 'Pan left', () => this.pan(-.08, 0)], ['→', 'Pan right', () => this.pan(.08, 0)],
      ['↑', 'Pan up', () => this.pan(0, .08)], ['↓', 'Pan down', () => this.pan(0, -.08)],
      ['Reset', 'Reset view', () => this.resetView()]
    ];
    for (const [text, label, action] of items) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = text; button.setAttribute('aria-label', label);
      button.title = label; this.listen(button, 'click', action); this.toolbar.append(button);
    }
    this.hint = document.createElement('p'); this.hint.className = 'bm-muscle-hint';
    this.hint.textContent = 'Drag to rotate · Pinch to zoom · Two fingers to move';
    this.status = document.createElement('p'); this.status.className = 'bm-muscle-status';
    this.status.setAttribute('role', 'status'); this.status.setAttribute('aria-live', 'polite');
    this.container.append(this.toolbar, this.hint, this.status);
  }

  bindInput() {
    const down = e => {
      if (!this.pointers.size) this.gesture = { moved: false, multi: false, button: e.button, start: performance.now() };
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size > 1) this.gesture.multi = true;
      this.setHover(null);
    };
    const move = e => {
      const origin = this.pointers.get(e.pointerId);
      if (origin && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 7) this.gesture.moved = true;
      if (!this.pointers.size && e.pointerType !== 'touch' && this.enabled && !this.loading) {
        this.setHover(this.pick(e.clientX, e.clientY)?.targetId || null);
      }
    };
    const up = e => {
      if (!this.pointers.has(e.pointerId)) return;
      const origin = this.pointers.get(e.pointerId);
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 7) this.gesture.moved = true;
      const g = this.gesture;
      this.pointers.delete(e.pointerId);
      const shouldSelect = !this.pointers.size && !g.moved && !g.multi && g.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey && performance.now() - g.start < 650;
      if (!this.pointers.size) this.gesture = null;
      if (shouldSelect && this.enabled && !this.loading) {
        const hit = this.pick(e.clientX, e.clientY);
        if (hit?.targetId) this.select(hit.targetId, { nodeName: hit.object.name, source: 'pointer' });
      }
    };
    const cancel = e => { this.pointers.delete(e.pointerId); if (this.gesture) this.gesture.moved = true; if (!this.pointers.size) this.gesture = null; };
    this.listen(this.canvas, 'pointerdown', down, true);
    this.listen(this.canvas, 'pointermove', move, true);
    this.listen(this.canvas, 'pointerup', up, true);
    this.listen(this.canvas, 'pointercancel', cancel, true);
    this.listen(this.canvas, 'lostpointercapture', cancel, true);
    this.listen(this.canvas, 'pointerleave', () => { if (!this.pointers.size) this.setHover(null); });
    this.listen(this.canvas, 'keydown', e => {
      const actions = {
        ArrowLeft: () => e.shiftKey ? this.pan(-.08, 0) : this.rotate(-Math.PI / 12),
        ArrowRight: () => e.shiftKey ? this.pan(.08, 0) : this.rotate(Math.PI / 12),
        ArrowUp: () => this.pan(0, .08), ArrowDown: () => this.pan(0, -.08),
        '+': () => this.zoom(1 / 1.2), '=': () => this.zoom(1 / 1.2), '-': () => this.zoom(1.2),
        Home: () => this.resetView()
      };
      if (actions[e.key]) { e.preventDefault(); actions[e.key](); }
    });
    this.listen(this.canvas, 'webglcontextlost', e => {
      e.preventDefault(); this.enabledBeforeContextLoss = this.enabled; this.setEnabled(false);
      this.status.textContent = 'The 3D view paused. Reload the model or use the accessible answer controls.';
      this.options.onError?.(new Error('WebGL context lost'));
    });
    this.listen(this.canvas, 'webglcontextrestored', () => {
      this.setEnabled(this.enabledBeforeContextLoss ?? true); this.status.textContent = ''; this.requestRender();
    });
  }

  async loadModel(model) {
    const info = this.mapping.models?.[model] || {};
    const url = this.modelURLs[model] || info.url;
    if (!url) throw new Error(`No model URL configured for ${model}.`);
    const token = ++this.requestToken;
    this.loading = true; this.setHover(null); this.status.textContent = 'Loading model…';
    this.options.onLoadingChange?.(true);
    try {
      const gltf = await this.loader.loadAsync(url);
      if (this.disposed || token !== this.requestToken) { disposeTree(gltf.scene); return false; }
      const previousView = this.root ? this.getView() : null;
      const previousPan = this.root ? this.controls.target.clone().sub(this.boundsCenter).divideScalar(this.height) : null;
      if (this.root) { this.scene.remove(this.root); disposeTree(this.root); }
      this.root = gltf.scene; this.model = model; this.meshes = []; this.targets.clear();
      this.visibilityDirty = true;
      const oldMaterials = new Set();
      this.root.traverse(node => {
        if (!node.isMesh) return;
        // GLTFLoader sanitizes names; consult the original glTF node name too.
        let sourceName = node.name;
        for (let p = node; p; p = p.parent) {
          const association = gltf.parser.associations.get(p);
          const original = association?.nodes !== undefined ? gltf.parser.json.nodes[association.nodes]?.name : null;
          if (original) { sourceName = original; break; }
        }
        const explicit = info.nodes?.[sourceName] || info.nodes?.[node.name] || {};
        let inherited = {};
        for (let p = node; p; p = p.parent) {
          if (p.userData?.muscleMapId || p.userData?.role) { inherited = p.userData; break; }
        }
        const data = { ...inherited, ...node.userData, ...explicit };
        const targetId = data.targetId || data.muscleMapId || null;
        const role = data.role || (targetId ? 'target' : HIDDEN_NAME.test(node.name) ? 'hidden' : 'context');
        const sourceMaterial = [].concat(node.material || [])[0];
        const neutralColor = data.neutralColor ? new THREE.Color(data.neutralColor) : role === 'target' ? new THREE.Color(COLORS.neutral) : sourceMaterial?.color?.clone() || new THREE.Color(COLORS.context);
        node.userData.bm = {
          targetId, role, sourceName, layer: data.layer || 'surface', visibleInLayers: data.visibleInLayers,
          locationLabel: data.locationLabel, neutralColor, baseVisible: role !== 'hidden' && data.visible !== false
        };
        for (const old of [].concat(node.material || [])) oldMaterials.add(old);
        node.material = new THREE.MeshStandardMaterial({
          color: neutralColor,
          roughness: .85, metalness: 0, side: THREE.FrontSide
        });
        node.castShadow = false; node.receiveShadow = false;
        this.meshes.push(node);
        if (role === 'target' && targetId) {
          if (!this.targets.has(targetId)) this.targets.set(targetId, []);
          this.targets.get(targetId).push(node);
        }
      });
      // This viewer replaces source materials, so dispose their texture resources now.
      const oldTextures = new Set();
      for (const mat of oldMaterials) for (const value of Object.values(mat)) if (value?.isTexture) oldTextures.add(value);
      for (const texture of oldTextures) { texture.source?.data?.close?.(); texture.dispose(); }
      for (const material of oldMaterials) material.dispose();
      this.scene.add(this.root);
      const box = new THREE.Box3().setFromObject(this.root);
      const size = box.getSize(new THREE.Vector3()); this.height = Math.max(size.y, .01);
      box.getCenter(this.boundsCenter);
      this.controls.minDistance = this.height * .16;
      this.controls.maxDistance = this.height * 3.2;
      this.camera.near = this.height / 1000; this.camera.far = this.height * 30; this.camera.updateProjectionMatrix();
      this.defaultYaw = info.frontYaw || 0;
      this.applyLayer(); this.applyColors();
      if (previousView && this.options.preserveViewOnModelChange !== false) {
        this.setView({ ...previousView, center: this.boundsCenter.clone().addScaledVector(previousPan, this.height).toArray() });
      } else this.resetView();
      this.status.textContent = `${model === 'female' ? 'Female' : 'Male'} model loaded.`;
      this.options.onModelLoaded?.({ model, targetIds: [...this.targets.keys()], meshCount: this.meshes.length });
      return true;
    } catch (error) {
      if (!this.disposed && token === this.requestToken) {
        this.status.textContent = 'Model unavailable. Use the accessible answer controls or retry loading.';
        this.options.onError?.(error);
      }
      throw error;
    } finally {
      if (token === this.requestToken && !this.disposed) {
        this.loading = false; this.options.onLoadingChange?.(false); this.requestRender();
      }
    }
  }

  setMapping(mapping) { this.mapping = mapping; }
  setEnabled(enabled) { this.enabled = Boolean(enabled); if (!this.enabled) this.setHover(null); }
  setQuestion(question = null) {
    this.question = question ? { ...question } : null;
    this.states.clear(); this.setHover(null); this.setLayer(question?.layer || 'surface');
    this.resetView(); this.applyColors();
  }
  setLayer(layer) {
    this.layer = layer || 'surface'; this.applyLayer(); this.setHover(null);
    this.options.onLayerChange?.(this.layer); this.requestRender();
  }
  applyLayer() {
    const preset = this.mapping.layers?.[this.layer] || {};
    const hideTargets = new Set(preset.hideTargets || []), showTargets = new Set(preset.showTargets || []);
    const hideNodes = new Set(preset.hideNodes || []), showNodes = new Set(preset.showNodes || []);
    for (const mesh of this.meshes) {
      const b = mesh.userData.bm;
      let visible = b.baseVisible && (b.visibleInLayers ? b.visibleInLayers.includes(this.layer) : b.layer === 'all' || b.layer === 'surface' || b.layer === this.layer);
      if (showTargets.has(b.targetId) || showNodes.has(mesh.name) || showNodes.has(b.sourceName)) visible = b.baseVisible;
      if (hideTargets.has(b.targetId) || hideNodes.has(mesh.name) || hideNodes.has(b.sourceName)) visible = false;
      mesh.visible = visible;
    }
    this.root?.updateMatrixWorld(true);
    this.visibilityDirty = true;
  }
  setRegionState(id, state = 'neutral') {
    if (!COLORS[state]) throw new Error(`Unknown region state: ${state}`);
    if (state === 'neutral') this.states.delete(id); else this.states.set(id, state);
    this.applyColors();
  }
  clearStates() { this.states.clear(); this.setHover(null); this.applyColors(); }
  setHover(id) {
    if (this.hoverId === id) return;
    this.hoverId = id; this.canvas.style.cursor = id ? 'pointer' : 'grab'; this.applyColors();
    this.options.onHover?.(id);
  }
  applyColors() {
    for (const mesh of this.meshes) {
      const b = mesh.userData.bm;
      const state = this.states.get(b.targetId) || (this.hoverId === b.targetId && b.targetId ? 'hover' : 'neutral');
      if (b.role === 'target' && state !== 'neutral') mesh.material.color.set(COLORS[state]);
      else mesh.material.color.copy(b.neutralColor);
    }
    this.requestRender();
  }
  pick(clientX, clientY) {
    if (!this.root || this.loading) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    this.pointerNDC.set((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1);
    this.scene.updateMatrixWorld(true); this.camera.updateMatrixWorld(true);
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const candidates = this.meshes.filter(m => effectiveVisible(m));
    const hit = this.raycaster.intersectObjects(candidates, false)[0];
    if (!hit || hit.object.userData.bm.role !== 'target') return null;
    return { ...hit, targetId: hit.object.userData.bm.targetId };
  }
  select(id, detail = {}) {
    if (!this.enabled || this.loading || !this.targets.has(id)) return false;
    if (!this.targets.get(id).some(effectiveVisible)) return false;
    if (detail.source !== 'pointer' && !this.getVisibleTargetIds().has(id)) return false;
    this.status.textContent = 'Region selected.';
    this.options.onSelect?.(id, { ...detail, model: this.model, layer: this.layer, questionId: this.question?.id });
    return true;
  }
  getAvailableChoices() {
    const visible = this.getVisibleTargetIds();
    return [...this.targets.entries()].filter(([id]) => visible.has(id)).map(([id, meshes], i) => ({
      id, locationLabel: meshes[0].userData.bm.locationLabel || `Region ${i + 1}`
    }));
  }
  getVisibleTargetIds() {
    if (!this.root) return new Set();
    if (!this.visibilityDirty) return new Set(this.visibleTargetIds);
    // An ID/depth pass excludes targets hidden by skin, clothes or other muscles.
    // This runs only when the accessible choice list is requested after a view change.
    const aspect = Math.max(.1, this.camera.aspect);
    const width = aspect >= 1 ? 384 : Math.max(64, Math.round(384 * aspect));
    const height = aspect >= 1 ? Math.max(64, Math.round(384 / aspect)) : 384;
    const target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: true, stencilBuffer: false });
    target.texture.colorSpace = THREE.NoColorSpace;
    const oldTarget = this.renderer.getRenderTarget(), oldBackground = this.scene.background;
    const meshMaterials = [], materials = new Map(), indexes = new Map(), reverse = new Map();
    let nextIndex = 1;
    for (const id of this.targets.keys()) { indexes.set(id, nextIndex); reverse.set(nextIndex++, id); }
    const pixels = new Uint8Array(width * height * 4);
    try {
      for (const mesh of this.meshes) {
        const b = mesh.userData.bm;
        const index = b.role === 'target' ? indexes.get(b.targetId) || 0 : 0;
        const key = `${index}:${mesh.material.side}`;
        if (!materials.has(key)) materials.set(key, new THREE.MeshBasicMaterial({
          color: new THREE.Color().setRGB((index & 255) / 255, ((index >> 8) & 255) / 255, ((index >> 16) & 255) / 255),
          toneMapped: false, side: mesh.material.side
        }));
        meshMaterials.push([mesh, mesh.material]); mesh.material = materials.get(key);
      }
      this.scene.background = new THREE.Color(0, 0, 0);
      this.renderer.setRenderTarget(target); this.renderer.render(this.scene, this.camera);
      this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      const counts = new Map();
      for (let i = 0; i < pixels.length; i += 4) {
        const index = pixels[i] | pixels[i + 1] << 8 | pixels[i + 2] << 16;
        if (reverse.has(index)) counts.set(index, (counts.get(index) || 0) + 1);
      }
      this.visibleTargetIds = new Set([...counts].filter(([, count]) => count >= 2).map(([index]) => reverse.get(index)));
      const widest = new Map();
      for (let y = 0; y < height; y++) {
        let x = 0;
        while (x < width) {
          const start = x, at = (y * width + x) * 4;
          const index = pixels[at] | pixels[at + 1] << 8 | pixels[at + 2] << 16;
          x++;
          while (x < width) {
            const next = (y * width + x) * 4;
            if ((pixels[next] | pixels[next + 1] << 8 | pixels[next + 2] << 16) !== index) break;
            x++;
          }
          const run = x - start;
          if (reverse.has(index) && (!widest.has(index) || widest.get(index).run < run)) widest.set(index, { run, u: (start + Math.floor(run / 2) + .5) / width, v: (y + .5) / height });
        }
      }
      this.visibleTargetSamples = new Map([...widest].map(([index, sample]) => [reverse.get(index), sample]));
      this.visibilityDirty = false;
    } finally {
      for (const [mesh, material] of meshMaterials) mesh.material = material;
      this.scene.background = oldBackground; this.renderer.setRenderTarget(oldTarget);
      for (const material of materials.values()) material.dispose(); target.dispose();
    }
    return new Set(this.visibleTargetIds);
  }
  getVisiblePickSample(id) {
    this.getVisibleTargetIds();
    const sample = this.visibleTargetSamples.get(id);
    if (!sample || !this.visibleTargetIds.has(id)) return null;
    const r = this.canvas.getBoundingClientRect();
    return { clientX: r.left + sample.u * r.width, clientY: r.bottom - sample.v * r.height };
  }
  getView() {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const length = offset.length();
    return { yaw: Math.atan2(offset.x, offset.z), distance: offset.length() / this.height,
      center: this.controls.target.toArray(), polar: length ? Math.acos(THREE.MathUtils.clamp(offset.y / length, -1, 1)) : Math.PI / 2 };
  }
  setView({ yaw = this.defaultYaw || 0, distance = 2, center = this.boundsCenter.toArray() } = {}) {
    this.controls.target.fromArray(center);
    const radius = THREE.MathUtils.clamp(distance * this.height, this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(Math.sin(yaw) * radius, 0, Math.cos(yaw) * radius));
    this.camera.up.set(0, 1, 0); this.clampPan(); this.controls.update(); this.requestRender();
  }
  resetView() {
    const questionView = this.question?.view || {};
    const vertical = this.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    const dist = Math.max(vertical, vertical / Math.max(this.camera.aspect, .7) * .55) * 1.12;
    this.setView({ yaw: questionView.yaw ?? this.defaultYaw ?? 0,
      distance: questionView.distance ?? dist / this.height,
      center: questionView.centerByModel?.[this.model] || questionView.center || (questionView.centerNormalized ? questionView.centerNormalized.map(v => v * this.height) : this.boundsCenter.toArray()) });
  }
  rotate(radians) { const view = this.getView(); this.setView({ ...view, yaw: view.yaw + radians }); }
  zoom(factor) { const view = this.getView(); this.setView({ ...view, distance: view.distance * factor }); }
  pan(dx, dy) {
    const view = this.getView();
    const right = new THREE.Vector3(Math.cos(view.yaw), 0, -Math.sin(view.yaw));
    const delta = right.multiplyScalar(dx * this.height).add(new THREE.Vector3(0, dy * this.height, 0));
    this.controls.target.add(delta); this.camera.position.add(delta); this.clampPan(); this.controls.update(); this.requestRender();
  }
  clampPan() {
    const c = this.boundsCenter, t = this.controls.target;
    const limited = new THREE.Vector3(THREE.MathUtils.clamp(t.x, c.x - this.height * .7, c.x + this.height * .7),
      THREE.MathUtils.clamp(t.y, c.y - this.height * .65, c.y + this.height * .65),
      THREE.MathUtils.clamp(t.z, c.z - this.height * .7, c.z + this.height * .7));
    const shift = limited.sub(t); t.add(shift); this.camera.position.add(shift);
  }
  resize() {
    const w = Math.max(1, this.viewport.clientWidth), h = Math.max(1, this.viewport.clientHeight);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h, false); this.visibilityDirty = true; this.requestRender();
  }
  requestRender() {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; if (!this.disposed) this.renderer.render(this.scene, this.camera); });
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.requestToken++; cancelAnimationFrame(this.raf);
    for (const fn of this.cleanup) fn(); this.observer.disconnect(); this.controls.dispose();
    disposeTree(this.root); this.renderer.dispose();
    this.viewport.remove(); this.toolbar.remove(); this.hint.remove(); this.status.remove();
    this.container.classList.remove('bm-muscle-viewer');
  }
}
