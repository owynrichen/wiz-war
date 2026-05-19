import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountCardScene } from '../src/components/CardSceneRenderer';

vi.mock('three', () => {
  class CanvasTexture {
    colorSpace = '';
    needsUpdate = false;
    anisotropy = 0;
    constructor(public canvas: HTMLCanvasElement) {}
    dispose() {}
  }

  class WebGLRenderer {
    static instances: WebGLRenderer[] = [];
    render = vi.fn();
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    dispose = vi.fn();
    constructor(public options: { canvas: HTMLCanvasElement }) {}
  }

  class Scene {
    background = null;
    add = vi.fn();
  }

  class Color {
    constructor(public value: string) {}
  }

  class PerspectiveCamera {
    position = { set: vi.fn() };
    aspect = 1;
    updateProjectionMatrix = vi.fn();
    constructor(public fov: number, public aspectInit: number, public near: number, public far: number) {
      this.aspect = aspectInit;
    }
  }

  class AmbientLight {
    constructor(public color: unknown, public intensity: number) {}
  }

  class DirectionalLight {
    position = { set: vi.fn() };
    constructor(public color: unknown, public intensity: number) {}
  }

  class Group {
    children: unknown[] = [];
    rotation = { x: 0, y: 0, z: 0 };
    add = vi.fn((...children: unknown[]) => this.children.push(...children));
  }

  class Mesh {
    position = { z: 0 };
    rotation = { y: 0 };
    material: unknown;
    geometry: unknown;
    constructor(geometry: unknown, material: unknown) {
      this.geometry = geometry;
      this.material = material;
    }
  }

  class BoxGeometry {
    constructor(public width: number, public height: number, public depth: number) {}
    dispose() {}
  }

  class PlaneGeometry {
    constructor(public width: number, public height: number) {}
    dispose() {}
  }

  class MeshStandardMaterial {
    map = null;
    constructor(public options: Record<string, unknown>) {}
    dispose() {}
  }

  class TextureLoader {
    load(url: string, onLoad: (texture: CanvasTexture) => void) {
      onLoad(new CanvasTexture(document.createElement('canvas') as HTMLCanvasElement));
    }
  }

  return {
    WebGLRenderer,
    Scene,
    Color,
    PerspectiveCamera,
    AmbientLight,
    DirectionalLight,
    Group,
    Mesh,
    BoxGeometry,
    PlaneGeometry,
    MeshStandardMaterial,
    CanvasTexture,
    TextureLoader,
    SRGBColorSpace: 'srgb',
  };
});

function create2dContext() {
  const gradient = { addColorStop: vi.fn() };
  return {
    clearRect: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    fillRect: vi.fn(),
    save: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillStyle: '',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    arcTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    textAlign: 'left',
    font: '',
    measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
    restore: vi.fn(),
    lineWidth: 0,
    strokeStyle: '',
  } as unknown as CanvasRenderingContext2D;
}

describe('CardSceneRenderer', () => {
  const originalWebGl = window.WebGLRenderingContext;
  let getContextSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
  });

  afterEach(() => {
    getContextSpy.mockRestore();
    Object.defineProperty(window, 'WebGLRenderingContext', { value: originalWebGl, configurable: true });
    vi.restoreAllMocks();
  });

  it('renders the fallback scene when webgl is unavailable', () => {
    Object.defineProperty(window, 'WebGLRenderingContext', { value: undefined, configurable: true });
    const ctx = create2dContext();
    getContextSpy.mockImplementation((kind: string) => (kind === '2d' ? (ctx as never) : null));

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 900;

    const handle = mountCardScene(canvas, {
      label: 'Fallback Card',
      school: 'Mentalism',
      cost: 2,
      imagePath: null,
      imageUrl: null,
      modelPath: '/assets/models/card/card.obj',
      frontTexturePath: 'imagePath',
      backTexturePath: '/assets/boards/blue back.png',
    });

    expect(ctx.fillText).toHaveBeenCalledWith('Mentalism', 52, 82);
    expect(ctx.fillText).toHaveBeenCalled();
    handle.dispose();
  });

  it('mounts the webgl scene and loads textures', () => {
    Object.defineProperty(window, 'WebGLRenderingContext', { value: function WebGLRenderingContext() {}, configurable: true });
    const ctx = create2dContext();
    const webglContext = {} as WebGLRenderingContext;
    getContextSpy.mockImplementation((kind: string) => {
      if (kind === '2d') return ctx as never;
      if (kind === 'webgl' || kind === 'webgl2') return webglContext as never;
      return null;
    });

    const canvas = document.createElement('canvas');
    Object.defineProperty(canvas, 'clientWidth', { value: 640, configurable: true });
    Object.defineProperty(canvas, 'clientHeight', { value: 900, configurable: true });

    const handle = mountCardScene(canvas, {
      label: 'Runtime Card',
      school: 'Chaos',
      cost: 4,
      imagePath: 'assets/cards/Chaos/Runtime Card.png',
      imageUrl: '/api/assets/runtime-card/image',
      modelPath: '/assets/models/card/card.obj',
      frontTexturePath: 'imagePath',
      backTexturePath: '/assets/boards/blue back.png',
    });

    expect(getContextSpy).toHaveBeenCalledWith('webgl2');
    handle.dispose();
  });
});
