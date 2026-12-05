// The tutorial guide wizard (wiz-war-3e3.4.2.7): a small canvas with the animated guide, for a corner overlay.
// It plays a named guide clip (one-shots settle back into idle) and eases its mouth to a viseme for lip sync.
// Decorative: the overlay's speech bubble carries the words. Loaded lazily (it pulls in three.js).
import { useAnimations, useGLTF } from '@react-three/drei';
import { extendGltf } from './gltfDecode';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { GUIDE_LOOPS, type GuideClip, type Viseme } from './guide';
import { modelUrl } from './Model3D';
import { applyMetalEnvironment, metalEnvironment, preparePiece } from './modelPrep';
import { warn } from './telemetry';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    warn('wizwar.client.guide.fallback', 'guide model failed to load', { 'exception.message': error.message });
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Guide({ url, clip, viseme, mouth, cue, still }: { url: string; clip: GuideClip; viseme: Viseme; mouth?: () => Viseme; cue: number; still: boolean }) {
  const { scene, animations } = useGLTF(url, false, false, extendGltf);
  const object = useMemo(() => preparePiece(scene), [scene]);
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => applyMetalEnvironment(object, metalEnvironment(gl)), [object, gl]);
  // marked ready once it has drawn (its shaders built): tests wait for it before a line starts
  const marked = useMemo(() => ({ done: false }), []);
  useFrame(() => {
    if (marked.done) return;
    marked.done = true;
    requestAnimationFrame(() => gl.domElement.closest('.guide-wizard')?.setAttribute('data-ready', ''));
  });
  const { actions, mixer, ref } = useAnimations(animations, object);
  // the mouths (meshes with viseme morph targets)
  const mouths = useMemo(() => {
    const out: THREE.Mesh[] = [];
    object.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh && m.morphTargetDictionary && Object.keys(m.morphTargetDictionary).some((k) => k.startsWith('viseme-'))) out.push(m);
    });
    return out;
  }, [object]);
  useEffect(() => {
    const action = actions[clip] ?? actions.idle;
    if (!action) return;
    const loops = GUIDE_LOOPS.includes(clip);
    action.reset().fadeIn(0.2).play();
    if (still) {
      // a still pose: the clip's opening frame, held
      action.paused = true;
      return () => void action.stop();
    }
    if (loops) return () => void action.fadeOut(0.2);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    const idle = actions.idle;
    const done = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== action || !idle) return;
      idle.reset().fadeIn(0.3).play();
      action.fadeOut(0.3);
    };
    mixer.addEventListener('finished', done);
    return () => {
      mixer.removeEventListener('finished', done);
      action.fadeOut(0.2);
      if (idle && idle !== action) idle.fadeOut(0.2);
    };
    // cue: the same clip again replays it
  }, [actions, mixer, clip, cue, still]);
  useFrame((_, dt) => {
    const k = Math.min(1, dt * 18);
    const shape = mouth ? mouth() : viseme;
    for (const m of mouths) {
      const dict = m.morphTargetDictionary!;
      const inf = m.morphTargetInfluences!;
      for (const [name, i] of Object.entries(dict)) {
        const target = name === `viseme-${shape}` ? 1 : 0;
        inf[i] += (target - inf[i]) * k;
      }
    }
  });
  return <primitive ref={ref} object={object} />;
}

// fixed canvas settings, so re-rendering the guide never reconfigures its canvas
const CAMERA = { position: [0, 0.62, 1.5] as [number, number, number], fov: 30 };
const DPR: [number, number] = [1, 1.5];
const GL = { alpha: true, premultipliedAlpha: true };
const aim = ({ camera }: { camera: THREE.Camera }) => camera.lookAt(0, 0.4, 0);

/**
 * The guide in its own canvas, filling its container (give the container a size). `clip` restarts on change;
 * `viseme` is the current mouth shape (rest when silent); changing `cue` replays the clip. For lip sync pass `mouth`
 * instead: a getter read every frame inside the canvas (no React re-render per mouth shape); it wins over `viseme`. Renders nothing until the
 * model is available. `still` holds the clip's opening frame (reduced motion: the system setting always does).
 */
export default function GuideWizard({
  clip = 'idle',
  viseme = 'rest',
  mouth,
  cue = 0,
  className,
  still = false,
  model = 'guide',
}: {
  clip?: GuideClip;
  viseme?: Viseme;
  mouth?: () => Viseme;
  cue?: number;
  className?: string;
  still?: boolean;
  /** which tutor: 'guide' (the Star sage) or 'guide-moon' (the Moon aunt) */
  model?: string;
}) {
  const url = modelUrl(model);
  if (!url) return null;
  return (
    <div className={`guide-wizard ${className ?? ''}`} data-model={model} aria-hidden="true">
      <Canvas camera={CAMERA} dpr={DPR} gl={GL} onCreated={aim}>
        <ambientLight intensity={0.9} />
        <hemisphereLight args={['#fff3dd', '#3a2d22', 0.8]} />
        <directionalLight position={[1.2, 2, 2]} intensity={1.8} />
        <directionalLight position={[-1.5, 1, -1]} intensity={0.6} color="#bcd0ff" />
        <Boundary>
          <Suspense fallback={null}>
            <Guide url={url} clip={clip} viseme={viseme} mouth={mouth} cue={cue} still={still || reducedMotion} />
          </Suspense>
        </Boundary>
      </Canvas>
    </div>
  );
}
