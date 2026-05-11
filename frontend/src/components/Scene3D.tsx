import { ReactNode } from 'react';

type Props = {
  title: string;
  description?: string;
  controls?: ReactNode;
  children: ReactNode;
  maxWidth?: number;
  aspectRatio?: string;
};

export default function Scene3D({ title, description, controls, children, maxWidth = 360, aspectRatio = '5 / 7' }: Props) {
  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
        <div>
          <div style={{ fontSize: 12, color: '#666', letterSpacing: 0.4, textTransform: 'uppercase' }}>{title}</div>
          {description ? <div style={{ marginTop: 4, fontSize: 13, color: '#555' }}>{description}</div> : null}
        </div>
        {controls ? <div>{controls}</div> : null}
      </div>

      <div
        style={{
          perspective: '1600px',
          width: '100%',
          maxWidth,
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio,
            borderRadius: 24,
            overflow: 'hidden',
            background:
              'radial-gradient(circle at top, rgba(255,255,255,0.55), rgba(255,255,255,0.08) 42%, rgba(0,0,0,0.08) 100%), linear-gradient(160deg, #f6f0e4 0%, #d8c9aa 52%, #b79e77 100%)',
            boxShadow: '0 20px 48px rgba(0,0,0,0.16)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: '10% 8%',
              borderRadius: 20,
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.14), rgba(255,255,255,0.02)), linear-gradient(135deg, rgba(38,27,49,0.12), rgba(38,27,49,0.02))',
              border: '1px solid rgba(255,255,255,0.18)',
              transform: 'rotateX(72deg) translateZ(-1px)',
              transformOrigin: 'center bottom',
            }}
          />

          <div
            style={{
              position: 'relative',
              zIndex: 1,
              width: '100%',
              height: '100%',
            }}
          >
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
