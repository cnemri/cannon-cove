import * as THREE from 'three';
import { Input } from './game/Input.js';
import { PirateGame } from './game/PirateGame.js';

const canvas = document.querySelector('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe6ff, 820, 3300);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 9000);
camera.position.set(0, 40, 60);

const input = new Input(canvas);
const minimapCanvas = document.querySelector('#minimap');

const game = new PirateGame({ scene, camera, renderer, input, minimapCanvas });
window.__game = game;
window.THREE = THREE;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// restart
const restart = () => window.location.reload();
document.querySelector('#restart-btn')?.addEventListener('click', restart);
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'r' && game.state !== 'playing') restart();
});

// hide loading screen
document.querySelector('#loading')?.classList.add('hidden');

const clock = new THREE.Clock();
function loop() {
  const dt = clock.getDelta();
  game.update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
loop();
