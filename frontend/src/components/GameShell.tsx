import SharedCardScene from './SharedCardScene';
import { sharedCardBinding } from '../data/renderCatalog';

export default function GameShell() {
  return (
    <section style={{ display: 'grid', gap: 20 }}>
      <header>
        <h2>Game UI</h2>
        <p>Runtime scene path that reuses the shared card renderer catalog.</p>
      </header>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr) 320px', alignItems: 'start' }}>
        <div style={{ border: '1px solid #ddd', borderRadius: 8, padding: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Board / Match Area</div>
          <p>Placeholder runtime shell for board, turn log, and actions.</p>
        </div>

        <div style={{ display: 'grid', gap: 12 }}>
          <SharedCardScene
            scene={{
              label: 'Runtime Card',
              school: 'Mentalism',
              cost: 2,
              imagePath: null,
              imageUrl: null,
              modelPath: sharedCardBinding.modelPath,
              frontTexturePath: sharedCardBinding.textures.front,
              backTexturePath: sharedCardBinding.textures.back,
            }}
          />
          <div style={{ fontSize: 12, color: '#666' }}>This scene uses the same mesh + texture contract as the editor preview.</div>
        </div>
      </div>
    </section>
  );
}
