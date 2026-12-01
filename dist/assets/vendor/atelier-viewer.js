import * as THREE from './three.module.min.js';
import { GLTFLoader } from './GLTFLoader.js';
import { OrbitControls } from './OrbitControls.js';
import { RoomEnvironment } from './RoomEnvironment.js';

function disposeModel(model) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  model.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) {
      if (!material) continue;
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value);
      }
    }
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
  textures.forEach(texture => texture.dispose());
}

// A demand-rendered studio. No animation loop, network environment map or model cache.
export function createAtelierView(container, options = {}) {
  let disposed = false;
  let contextLost = false;
  let requestId = 0;
  let frame = 0;
  let pending = null;
  let model = null;
  let radius = 1;
  let homeDirection = new THREE.Vector3(3.25, 3.65, 7.2).normalize();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '입체 모델. 방향키로 회전하고 더하기와 빼기로 확대와 축소해요.');
  canvas.setAttribute('role', 'img');
  container.append(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 200);
  camera.position.set(3, 2.5, 7);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.autoRotate = false;
  controls.enablePan = true;
  controls.rotateSpeed = 0.7;
  controls.zoomSpeed = 0.75;
  controls.maxPolarAngle = Math.PI - 0.08;
  controls.minPolarAngle = 0.08;

  const hemi = new THREE.HemisphereLight(0xf8f3e6, 0x64787a, 1.35);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffe5bf, 3.0);
  key.position.set(-4.5, 7.5, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -5;
  key.shadow.camera.right = 5;
  key.shadow.camera.top = 5;
  key.shadow.camera.bottom = -5;
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = 30;
  key.shadow.normalBias = 0.015;
  key.shadow.bias = -0.0002;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xc6e7ff, 1.8);
  fill.position.set(6, 3, 2);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffe4bb, 2.5);
  rim.position.set(2, 5, -6);
  scene.add(rim);
  let environment = null;
  const room = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    environment = pmrem.fromScene(room, 0.04);
    scene.environment = environment.texture;
  } catch (error) {
    // The three studio lights also provide a complete view on limited GPUs.
  } finally {
    room.dispose();
    pmrem.dispose();
  }

  function render() {
    frame = 0;
    if (!disposed && !contextLost) renderer.render(scene, camera);
  }
  function requestRender() {
    if (!disposed && !contextLost && !frame) frame = requestAnimationFrame(render);
  }
  function resize() {
    if (disposed) return;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    requestRender();
  }
  function reset() {
    if (disposed || !model) return;
    const halfVertical = THREE.MathUtils.degToRad(camera.fov * 0.5);
    const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect);
    const distance = radius / Math.sin(Math.min(halfVertical, halfHorizontal)) * 1.08;
    camera.position.copy(homeDirection).multiplyScalar(distance);
    camera.near = Math.max(0.005, radius / 150);
    camera.far = radius * 100;
    camera.updateProjectionMatrix();
    controls.target.set(0, 0, 0);
    controls.minDistance = radius * 1.1;
    controls.maxDistance = radius * 14;
    controls.update();
    requestRender();
  }
  function zoom(factor) {
    if (disposed || !model || !Number.isFinite(factor) || factor <= 0) return;
    const offset = camera.position.clone().sub(controls.target);
    const distance = THREE.MathUtils.clamp(offset.length() / factor, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setLength(distance));
    controls.update();
    requestRender();
  }
  function rotate(horizontal, vertical) {
    const offset = camera.position.clone().sub(controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += horizontal;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + vertical, controls.minPolarAngle, controls.maxPolarAngle);
    camera.position.copy(controls.target).add(offset.setFromSpherical(spherical));
    controls.update();
    requestRender();
  }
  function onKey(event) {
    if (!model) return;
    const amount = event.shiftKey ? 0.26 : 0.12;
    const keys = {
      ArrowLeft: () => rotate(-amount, 0), ArrowRight: () => rotate(amount, 0),
      ArrowUp: () => rotate(0, -amount), ArrowDown: () => rotate(0, amount),
      '+': () => zoom(1.15), '=': () => zoom(1.15), '-': () => zoom(1 / 1.15),
      Home: reset
    };
    if (keys[event.key]) { event.preventDefault(); keys[event.key](); }
  }
  function onContextLost(event) {
    event.preventDefault();
    if (disposed) return;
    contextLost = true;
    options.onUnavailable?.();
  }
  canvas.addEventListener('keydown', onKey);
  canvas.addEventListener('webglcontextlost', onContextLost);
  controls.addEventListener('change', requestRender);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  async function load(url, id, name) {
    if (disposed || contextLost) throw new Error('The studio is closed.');
    const version = ++requestId;
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    if (model) { scene.remove(model); disposeModel(model); model = null; }
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error('The selected model could not be opened.');
      const buffer = await response.arrayBuffer();
      if (disposed || version !== requestId) return false;
      const gltf = await new GLTFLoader().parseAsync(buffer, new URL('.', new URL(url, document.baseURI)).href);
      if (disposed || version !== requestId || contextLost) {
        disposeModel(gltf.scene);
        return false;
      }
      model = gltf.scene;
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const largest = Math.max(size.x, size.y, size.z);
      if (!Number.isFinite(largest) || largest <= 0) {
        disposeModel(model); model = null;
        throw new Error('The selected model is empty.');
      }
      const scale = 3.4 / largest;
      model.position.sub(center);
      const group = new THREE.Group();
      group.add(model);
      group.scale.setScalar(scale);
      model = group;
      model.traverse(object => {
        if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; }
      });
      scene.add(model);
      radius = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere()).radius;
      if (id.startsWith('bangul')) homeDirection.set(1, 0.48, 8.4).normalize();
      else if (id.startsWith('icon_') || id.startsWith('button_') || id.startsWith('panel_') || id === 'focus_ring') homeDirection.set(0.18, 0.5, 7).normalize();
      else if (id === 'blueprint_scroll' || id === 'blueprint_workbench_quiet') homeDirection.set(0.8, 7.5, 5).normalize();
      else if (id.startsWith('workshop_') && id !== 'workshop_exterior') homeDirection.set(1.9, 3.58, 10).normalize();
      else homeDirection.set(3.25, 3.65, 7.2).normalize();
      canvas.setAttribute('aria-label', `${name}의 입체 모델. 방향키로 회전하고 더하기와 빼기로 확대와 축소해요.`);
      resize();
      reset();
      renderer.render(scene, camera);
      return true;
    } catch (error) {
      if (disposed || version !== requestId || error.name === 'AbortError') return false;
      throw error;
    } finally {
      if (pending === controller) pending = null;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    requestId += 1;
    pending?.abort();
    cancelAnimationFrame(frame);
    observer.disconnect();
    controls.removeEventListener('change', requestRender);
    controls.dispose();
    canvas.removeEventListener('keydown', onKey);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    if (model) { scene.remove(model); disposeModel(model); model = null; }
    environment?.dispose();
    key.shadow.map?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }
  return { load, zoom, reset, dispose };
}
