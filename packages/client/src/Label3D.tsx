// Text labels drawn inside the 3D scene (canvas-texture sprites). Used instead of DOM overlays (drei Html),
// which could fail to unmount ("removeChild") when pieces and the canvas came and went mid-frame.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { crispObjects } from './paintFlag';

const PX = 48; // canvas pixels per text line

export function Label({
  text,
  position,
  height = 0.22,
  color = '#ffe082',
  background = true,
  opacity = 1,
}: {
  text: string;
  position: [number, number, number];
  /** world-space height of the label */
  height?: number;
  color?: string;
  background?: boolean;
  opacity?: number;
}) {
  const { tex, aspect } = useMemo(() => {
    const c = document.createElement('canvas');
    const g = c.getContext('2d')!;
    const font = `bold ${Math.round(PX * 0.62)}px Georgia, serif`;
    g.font = font;
    const w = Math.ceil(g.measureText(text).width) + PX * 0.6;
    c.width = Math.max(PX, w);
    c.height = PX;
    if (background) {
      g.fillStyle = 'rgba(20, 15, 11, 0.9)';
      g.strokeStyle = '#f3c96b';
      g.lineWidth = 3;
      g.beginPath();
      g.roundRect(2, 2, c.width - 4, PX - 4, 10);
      g.fill();
      g.stroke();
    }
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (!background) {
      g.lineWidth = 6;
      g.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      g.strokeText(text, c.width / 2, PX / 2 + 2);
    }
    g.fillStyle = color;
    g.fillText(text, c.width / 2, PX / 2 + 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return { tex: t, aspect: c.width / PX };
  }, [text, color, background]);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <sprite
      ref={(sp) => {
        // kept crisp under the painterly filter (PaintPass moves it to the crisp layer while mounted)
        if (!sp) return;
        crispObjects.add(sp);
        return () => void crispObjects.delete(sp);
      }}
      raycast={() => null}
      position={position}
      scale={[height * aspect, height, 1]}
      renderOrder={20}
    >
      <spriteMaterial map={tex} depthTest={false} transparent opacity={opacity} />
    </sprite>
  );
}
