// Wizard appearance picker (spec 002): one option per part, a live 3D preview, saved on the player's profile.
// Loaded lazily from the lobby and the waiting room, so the lobby bundle stays small.
import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useState } from 'react';
import type { WizardLook } from '@wizwar/engine';
import { colorHex } from './Board';
import { Model } from './Model3D';
import { Lighting } from './Tabletop3D';
import { LOOK_SLOTS, LOOK_VARIANTS, lookParts, type LookSlot } from './wizardLook';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const COLORS = ['red', 'blue', 'green', 'yellow', 'purple'];
export const SLOT_LABEL: Record<LookSlot, string> = { body: 'Body', hat: 'Hat', robe: 'Robe', prop: 'Held item' };

/** A short description of a look, e.g. "female, mushroom hat, cloak robe, lantern". */
export function describeLook(l: WizardLook): string {
  return `${l.body}, ${l.hat} hat, ${l.robe} robe, ${l.prop}`;
}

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
    <section className="panel look-picker" aria-label="Wizard appearance">
      <div className="row">
        <h2 className="grow">Your miniature</h2>
        {onClose && (
          <button type="button" onClick={onClose}>
            Done
          </button>
        )}
      </div>
      {webgl ? (
        <div className="library-stage look-stage" role="img" aria-label={`Preview: ${describeLook(draft)}`}>
          <Canvas shadows camera={{ position: [0.9, 0.8, 1.3], fov: 40 }} dpr={[1, 1.5]}>
            <color attach="background" args={['#15100c']} />
            <Lighting cx={0} cz={0} shadows />
            <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.001, 0]}>
              <circleGeometry args={[1.2, 40]} />
              <meshStandardMaterial color="#2a2b30" roughness={0.95} />
            </mesh>
            <Model id="wizard" tint={colorHex(color)} clip="idle" parts={lookParts(draft)} fallback={null} />
            <OrbitControls target={[0, 0.35, 0]} autoRotate={!reducedMotion} autoRotateSpeed={1.5} minDistance={0.8} maxDistance={3} />
          </Canvas>
        </div>
      ) : (
        <p className="muted small">3D preview isn't available on this device; your choices still apply in the game.</p>
      )}
      <p aria-live="polite" className="small">
        Your wizard: {describeLook(draft)}
      </p>
      {LOOK_SLOTS.map((s) => (
        <fieldset key={s} className="look-slot">
          <legend>{SLOT_LABEL[s]}</legend>
          <div className="row" role="group" aria-label={SLOT_LABEL[s]}>
            {LOOK_VARIANTS[s].map((v) => (
              <button key={v} type="button" className={`chip ${draft[s] === v ? 'on' : ''}`} aria-pressed={draft[s] === v} onClick={() => pick({ ...draft, [s]: v })}>
                {v}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      {!seatColor && (
        <div className="row" role="group" aria-label="Preview colour">
          <span className="muted small">Preview colour (yours is set by your seat):</span>
          {COLORS.map((c) => (
            <button key={c} type="button" className={`chip ${color === c ? 'on' : ''}`} aria-pressed={color === c} onClick={() => setColor(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
