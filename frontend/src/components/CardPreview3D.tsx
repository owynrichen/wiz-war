import { useEffect, useMemo, useRef } from 'react';
import { AssetMetadata } from './MetadataEditor';
import Scene3D from './Scene3D';
import { sharedCardBinding } from '../data/renderCatalog';

type Props = {
  asset: AssetMetadata;
};

function buildSceneSummary(asset: AssetMetadata) {
  return {
    label: asset.name,
    school: asset.school ?? 'Unknown',
    cost: asset.cost ?? 'n/a',
    imagePath: asset.imagePath ?? null,
    modelPath: asset.modelPath ?? sharedCardBinding.modelPath,
    frontTexturePath: asset.frontTexturePath ?? sharedCardBinding.textures.front,
    backTexturePath: asset.backTexturePath ?? sharedCardBinding.textures.back,
  };
}

export default function CardPreview3D({ asset }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scene = useMemo(() => buildSceneSummary(asset), [asset]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const image = new Image();
    let cancelled = false;

    function drawCard(texture: HTMLImageElement | null) {
      ctx.clearRect(0, 0, width, height);

      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, '#f8f3e6');
      gradient.addColorStop(1, '#ccb487');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.translate(width / 2, height / 2 + 20);
      ctx.rotate(-0.08);
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 18;

      const cardWidth = width * 0.46;
      const cardHeight = height * 0.66;
      const x = -cardWidth / 2;
      const y = -cardHeight / 2;
      const radius = 28;

      ctx.fillStyle = '#f7f1df';
      roundRect(ctx, x, y, cardWidth, cardHeight, radius);
      ctx.fill();

      ctx.strokeStyle = 'rgba(0,0,0,0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (texture) {
        ctx.save();
        roundRect(ctx, x + 10, y + 10, cardWidth - 20, cardHeight - 20, radius - 8);
        ctx.clip();
        ctx.drawImage(texture, x + 10, y + 10, cardWidth - 20, cardHeight - 20);
        ctx.restore();
      }

      const topBandHeight = 42;
      ctx.fillStyle = 'rgba(246,239,223,0.86)';
      ctx.fillRect(x + 14, y + 14, cardWidth - 28, topBandHeight);
      ctx.fillStyle = '#1b1b1b';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(scene.school, x + 24, y + 42);
      ctx.textAlign = 'right';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText('Front', x + cardWidth - 24, y + 42);

      ctx.fillStyle = 'rgba(255,255,255,0.76)';
      ctx.fillRect(x + 18, y + cardHeight - 92, cardWidth - 36, 64);
      ctx.fillStyle = '#161616';
      ctx.textAlign = 'left';
      ctx.font = '800 24px system-ui, sans-serif';
      ctx.fillText(scene.label, x + 30, y + cardHeight - 56);
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText(`Cost ${scene.cost}`, x + 30, y + cardHeight - 32);

      ctx.restore();

      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(`Mesh: ${scene.modelPath}`, 20, height - 54);
      ctx.fillText(`Front texture: ${scene.frontTexturePath}`, 20, height - 36);
      ctx.fillText(`Back texture: ${scene.backTexturePath}`, 20, height - 18);
    }

    if (scene.imagePath) {
      image.onload = () => {
        if (!cancelled) drawCard(image);
      };
      image.onerror = () => {
        if (!cancelled) drawCard(null);
      };
      image.src = `/api/assets/${encodeURIComponent(asset.id)}/image`;
    } else {
      drawCard(null);
    }

    return () => {
      cancelled = true;
    };
  }, [asset.id, scene]);

  return (
    <Scene3D title="3D card preview" description="Canvas renderer driven by the shared card scene catalog.">
      <div
        style={{
          width: '100%',
          minHeight: 420,
          display: 'grid',
          gap: 12,
        }}
      >
        <canvas
          ref={canvasRef}
          aria-label="Card renderer canvas"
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
        <div style={{ display: 'grid', gap: 6, gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', fontSize: 11, color: '#555' }}>
          <div>Mesh: {scene.modelPath}</div>
          <div>Front texture: {scene.frontTexturePath}</div>
          <div>Back texture: {scene.backTexturePath}</div>
        </div>
        <div style={{ fontSize: 12, color: '#666' }}>
          {scene.label} · {scene.school} · Cost {scene.cost}
        </div>
      </div>
    </Scene3D>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.max(0, Math.min(radius, Math.min(width, height) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}
