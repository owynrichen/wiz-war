// Wizard appearance picker (spec 002): one option per part, a live 3D preview, saved on the player's profile.
// Loaded lazily from the lobby and the waiting room, so the lobby bundle stays small.
import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useState } from 'react';
import type { WizardLook } from '@wizwar/engine';
import { colorHex } from './Board';
import { Model } from './Model3D';
import { Lighting } from './Tabletop3D';
import { describeLook, LOOK_SLOTS, LOOK_VARIANTS, lookParts, randomLook, slotLabel, optionLabel, withSlot } from './wizardLook';
import { t } from './i18n';
import { TREASURE_STYLES, treasureParts } from './treasureKit';
import { Chest } from './Pieces3D';
import './lookPicker.css';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const COLORS = ['red', 'blue', 'green', 'yellow', 'purple'];

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export default function LookPicker({ look, onChange, color: seatColor, onClose }: { look: WizardLook; onChange: (l: WizardLook) => void; color?: string; onClose?: () => void }) {
  // a local draft so the preview follows every click at once; each change is also saved
  const [draft, setDraft] = useState(look);
  const [color, setColor] = useState(seatColor ?? 'blue');
  const [webgl] = useState(hasWebGL);
  const pick = (next: WizardLook) => {
    setDraft(next);
    onChange(next);
  };
  return (
    <section className="panel look-picker" aria-label={t('look.title')}>
      <div className="row">
        <h2 className="grow">{t('look.heading')}</h2>
        <button type="button" onClick={() => pick(randomLook())}>
          {t('look.randomise')}
        </button>
        {onClose && (
          <button type="button" onClick={onClose}>
            {t('look.done')}
          </button>
        )}
      </div>
      {webgl ? (
        <div className="library-stage look-stage" role="img" aria-label={t('look.preview', { look: describeLook(draft) })}>
          <Canvas shadows camera={{ position: [0.9, 0.8, 1.3], fov: 40 }} dpr={[1, 1.5]}>
            <color attach="background" args={['#15100c']} />
            <Lighting cx={0} cz={0} shadows />
            <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.001, 0]}>
              <circleGeometry args={[1.2, 40]} />
              <meshStandardMaterial color="#2a2b30" roughness={0.95} />
            </mesh>
            <Model id="wizard" tint={colorHex(color)} clip="idle" parts={lookParts(draft)} fallback={null} />
            {draft.chest && (
              <group position={[0.42, 0, 0.12]} rotation={[0, -0.5, 0]} scale={0.8}>
                <Model id="treasure" tint={colorHex(color)} glow={colorHex(color)} parts={treasureParts(draft.chest)} fallback={<Chest color={colorHex(color)} />} />
              </group>
            )}
            <OrbitControls target={[0, 0.35, 0]} autoRotate={!reducedMotion} autoRotateSpeed={1.5} minDistance={0.8} maxDistance={3} />
          </Canvas>
        </div>
      ) : (
        <p className="muted small">{t('look.no3d')}</p>
      )}
      <p aria-live="polite" className="small">
        {t('look.yours', { look: describeLook(draft) })}
      </p>
      {LOOK_SLOTS.map((s) => (
        <fieldset key={s} className="look-slot">
          <legend>{slotLabel(s)}</legend>
          <div className="row" role="group" aria-label={slotLabel(s)}>
            {LOOK_VARIANTS[s].map((v) => (
              <button key={v} type="button" className={`chip ${draft[s] === v ? 'on' : ''}`} aria-pressed={draft[s] === v} onClick={() => pick(withSlot(draft, s, v))}>
                {optionLabel(s, v)}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <fieldset className="look-slot">
        <legend>{t('look.slot.chest')}</legend>
        <div className="row" role="group" aria-label={t('look.slot.chest')}>
          {TREASURE_STYLES.map((c) => (
            <button key={c} type="button" className={`chip ${draft.chest === c ? 'on' : ''}`} aria-pressed={draft.chest === c} onClick={() => pick({ ...draft, chest: c })}>
              {t(`chest.${c}`)}
            </button>
          ))}
        </div>
      </fieldset>
      {!seatColor && (
        <div className="row" role="group" aria-label={t('look.previewColour')}>
          <span className="muted small">{t('look.previewColourHint')}</span>
          {COLORS.map((c) => (
            <button key={c} type="button" className={`chip ${color === c ? 'on' : ''}`} aria-pressed={color === c} onClick={() => setColor(c)}>
              {t(`colour.${c}`)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
