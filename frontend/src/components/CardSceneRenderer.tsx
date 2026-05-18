import * as THREE from 'three';

export type CardScene = {
  label: string;
  school: string;
  cost: number | string;
  imagePath: string | null;
  imageUrl: string | null;
  modelPath: string;
  frontTexturePath: string;
  backTexturePath: string;
};

export type CardSceneHandle = {
  dispose: () => void;
};

export function mountCardScene(canvas: HTMLCanvasElement, scene: CardScene): CardSceneHandle {
  if (!canUseWebGl(canvas)) {
    return mountFallbackScene(canvas, scene);
  }

  try {
    return mountWebGlScene(canvas, scene);
  } catch {
    return mountFallbackScene(canvas, scene);
  }
}

function canUseWebGl(canvas: HTMLCanvasElement) {
  if (typeof window === 'undefined') return false;
  if (typeof window.WebGLRenderingContext === 'undefined') return false;
  return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
}

function mountWebGlScene(canvas: HTMLCanvasElement, scene: CardScene): CardSceneHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height, false);

  const root = new THREE.Scene();
  root.background = new THREE.Color('#f3e7cd');

  const camera = new THREE.PerspectiveCamera(42, getAspect(canvas), 0.1, 100);
  camera.position.set(0, 0.2, 4.2);

  const ambient = new THREE.AmbientLight(0xffffff, 1.8);
  root.add(ambient);

  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2, 3, 4);
  root.add(key);

  const fill = new THREE.DirectionalLight(0x8f6db5, 0.8);
  fill.position.set(-2, 0.5, 2);
  root.add(fill);

  const group = new THREE.Group();
  root.add(group);

  const card = new THREE.Group();
  group.add(card);

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 3.36, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xf8f1df, roughness: 0.82, metalness: 0.04 })
  );
  card.add(body);

  const frontPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.24, 3.22),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.0 })
  );
  frontPlane.position.z = 0.011;
  card.add(frontPlane);

  const backPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.24, 3.22),
    new THREE.MeshStandardMaterial({ color: 0x2a1f39, roughness: 0.98, metalness: 0.0 })
  );
  backPlane.rotation.y = Math.PI;
  backPlane.position.z = -0.011;
  card.add(backPlane);

  const titleTexture = makeLabelTexture(scene.label, scene.school, scene.cost);
  (frontPlane.material as THREE.MeshStandardMaterial).map = titleTexture;
  (frontPlane.material as THREE.MeshStandardMaterial).needsUpdate = true;

  if (scene.imageUrl) {
    const loader = new THREE.TextureLoader();
    loader.load(
      scene.imageUrl,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        (frontPlane.material as THREE.MeshStandardMaterial).map = texture;
        (frontPlane.material as THREE.MeshStandardMaterial).needsUpdate = true;
      },
      undefined,
      () => {
        // keep the label texture if the image fails to load
      }
    );
  }

  const backTexture = makeBackTexture();
  (backPlane.material as THREE.MeshStandardMaterial).map = backTexture;
  (backPlane.material as THREE.MeshStandardMaterial).needsUpdate = true;

  group.rotation.x = -0.18;
  group.rotation.y = 0.5;

  let raf = 0;
  const render = () => {
    group.rotation.y += 0.007;
    renderer.render(root, camera);
    raf = window.requestAnimationFrame(render);
  };

  render();

  const handleResize = () => {
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    renderer.setSize(width, height, false);
    camera.aspect = getAspect(canvas);
    camera.updateProjectionMatrix();
  };

  window.addEventListener('resize', handleResize);

  return {
    dispose() {
      window.removeEventListener('resize', handleResize);
      window.cancelAnimationFrame(raf);
      titleTexture.dispose();
      backTexture.dispose();
      body.geometry.dispose();
      frontPlane.geometry.dispose();
      backPlane.geometry.dispose();
      (body.material as THREE.Material).dispose();
      (frontPlane.material as THREE.Material).dispose();
      (backPlane.material as THREE.Material).dispose();
      renderer.dispose();
    },
  };
}

function mountFallbackScene(canvas: HTMLCanvasElement, scene: CardScene): CardSceneHandle {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dispose() {} };

  drawFallbackScene(ctx, canvas.width, canvas.height, scene);
  return { dispose() {} };
}

function getAspect(canvas: HTMLCanvasElement) {
  const width = canvas.clientWidth || canvas.width;
  const height = canvas.clientHeight || canvas.height;
  return height === 0 ? 1 : width / height;
}

function makeLabelTexture(label: string, school: string, cost: number | string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.fillStyle = '#f7f1df';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.fillRect(34, 34, 444, 84);
  ctx.fillStyle = '#1a1a1a';
  ctx.font = '700 32px system-ui, sans-serif';
  ctx.fillText(school, 52, 86);
  ctx.textAlign = 'right';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('Front', 460, 86);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#181818';
  ctx.font = '800 42px system-ui, sans-serif';
  wrapText(ctx, label, 56, 606, 400, 48);
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.fillText(`Cost ${cost}`, 56, 672);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function makeBackTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const gradient = ctx.createLinearGradient(0, 0, 512, 768);
  gradient.addColorStop(0, '#2f2042');
  gradient.addColorStop(1, '#5d3b7e');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 768);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.arc(256, 360, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f7e8b2';
  ctx.font = '800 64px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('WIZ WAR', 256, 396);
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText('Shared card back', 256, 446);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function drawFallbackScene(ctx: CanvasRenderingContext2D, width: number, height: number, scene: CardScene) {
  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, '#f7f1df');
  background.addColorStop(1, '#ccb487');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillRect(30, 30, width - 60, height - 60);
  ctx.fillStyle = '#1b1b1b';
  ctx.font = '700 28px system-ui, sans-serif';
  ctx.fillText(scene.school, 52, 82);
  ctx.font = '800 40px system-ui, sans-serif';
  wrapText(ctx, scene.label, 52, height - 120, width - 104, 42);
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillText(`Cost ${scene.cost}`, 52, height - 36);
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const words = text.split(/\s+/);
  let line = '';
  let offsetY = 0;

  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, y + offsetY);
      line = word;
      offsetY += lineHeight;
    } else {
      line = testLine;
    }
  }

  if (line) ctx.fillText(line, x, y + offsetY);
}
