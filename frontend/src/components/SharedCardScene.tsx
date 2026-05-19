import { useEffect, useMemo, useRef } from 'react';
import { CardScene, mountCardScene } from './CardSceneRenderer';

type Props = {
  scene: CardScene;
};

export default function SharedCardScene({ scene }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const memoScene = useMemo(() => scene, [scene]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handle = mountCardScene(canvas, memoScene);
    return () => handle.dispose();
  }, [memoScene]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Shared card scene"
      width={640}
      height={900}
      style={{
        width: '100%',
        height: '100%',
        minHeight: 360,
        borderRadius: 20,
        border: '1px solid rgba(0,0,0,0.12)',
        boxShadow: '0 18px 40px rgba(0,0,0,0.18)',
        background: 'linear-gradient(160deg, #f7f1df 0%, #d9c39f 100%)',
      }}
    />
  );
}
