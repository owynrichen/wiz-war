// The draw deck and discard pile on the 3D table (wiz-war-8ew.40): stacks that grow and shrink with the deck and
// discard, the painted card back on the deck, the last discarded card face up, and a card sliding off the deck to
// the drawing player's play area or onto the discard pile.
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { capTexture } from './textureBudget';
import type { GameView } from '@wizwar/engine';
import { Label } from './Label3D';
import { playAreaSlots } from './Board3D';
import { cardFaceUrl } from './cardRender';
import { cardName, t } from './i18n';
import { pileHeight, pilePlacement } from './pileLayout';

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const CARD_W = 0.93; // matches the cards in play (Board3D)
const CARD_H = (CARD_W * 1052) / 670;
const BACK_URL = '/assets/cards/icons/back-card.webp';
const FLIGHT_SECS = 0.7;

function useTex(url: string | null): THREE.Texture | null {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    let loaded: THREE.Texture | null = null;
    new THREE.TextureLoader().load(
      url,
      (tx) => {
        tx.colorSpace = THREE.SRGBColorSpace;
        tx.anisotropy = 8;
        capTexture(tx);
        loaded = tx;
        if (live) setTex(tx);
        else tx.dispose();
      },
      undefined,
      () => live && console.warn(`3D board: could not load ${url}`),
    );
    return () => {
      live = false;
      loaded?.dispose();
    };
  }, [url]);
  return tex;
}

function Pile({ count, top, label, position }: { count: number; top: THREE.Texture | null; label: string; position: [number, number, number] }) {
  const [hover, setHover] = useState(false);
  const h = pileHeight(count);
  const onOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHover(true);
  };
  return (
    <group position={position} onPointerOver={onOver} onPointerOut={() => setHover(false)}>
      {count > 0 ? (
        <>
          <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[CARD_W, h, CARD_H]} />
            <meshStandardMaterial color="#e8dcc0" roughness={0.9} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, h + 0.001, 0]}>
            <planeGeometry args={[CARD_W, CARD_H]} />
            <meshStandardMaterial key={top ? top.uuid : 'none'} map={top} color={top ? '#ffffff' : '#6b4a2b'} roughness={0.7} />
          </mesh>
        </>
      ) : (
        // an empty pile is a faint outline on the table
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshStandardMaterial color="#000000" transparent opacity={0.25} />
        </mesh>
      )}
      {hover && <Label text={label} position={[0, h + 0.7, 0]} />}
    </group>
  );
}

interface Flight {
  id: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
}

/** A face-down card sliding (with a little lift) between two table spots, then gone. */
function FlyingCard({ f, back, done }: { f: Flight; back: THREE.Texture | null; done: () => void }) {
  const ref = useRef<THREE.Mesh>(null);
  const start = useRef<number | null>(null);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    start.current ??= clock.elapsedTime;
    const k = Math.min(1, (clock.elapsedTime - start.current) / FLIGHT_SECS);
    const e = k * k * (3 - 2 * k);
    m.position.lerpVectors(f.from, f.to, e);
    m.position.y += Math.sin(k * Math.PI) * 0.5 + 0.02;
    if (k >= 1) done();
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={f.from} castShadow>
      <planeGeometry args={[CARD_W, CARD_H]} />
      <meshStandardMaterial key={back ? back.uuid : 'none'} map={back} color={back ? '#ffffff' : '#6b4a2b'} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function TablePiles({ view }: { view: GameView }) {
  const homes = view.board.homes;
  const { deck, discard } = useMemo(() => pilePlacement(view.board, Object.values(homes)), [view.board, homes]);
  const back = useTex(BACK_URL);
  const topId = view.discard[view.discard.length - 1];
  const topDef = topId ? view.cards[topId]?.defId : undefined;
  const [faceUrl, setFaceUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!topDef) return setFaceUrl(null);
    let live = true;
    void cardFaceUrl(topDef, 512).then((u) => live && setFaceUrl(u));
    return () => {
      live = false;
    };
  }, [topDef]);
  const face = useTex(faceUrl);

  const [flights, setFlights] = useState<Flight[]>([]);
  const lastSeq = useRef(view.log.length ? view.log[view.log.length - 1].seq : -1);
  const n = useRef(0);
  useEffect(() => {
    const fresh = view.log.filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    if (reducedMotion) return;
    const add: Flight[] = [];
    for (const e of fresh) {
      if ((e.type !== 'draw' && e.type !== 'discard') || !e.playerId) continue;
      const home = view.board.homes[e.playerId];
      if (!home) continue;
      const area = new THREE.Vector3(...playAreaSlots(view.board, home, 1)[0].pos);
      const d = new THREE.Vector3(...deck).setY(pileHeight(view.deckSize));
      const x = new THREE.Vector3(...discard).setY(pileHeight(view.discard.length));
      add.push(e.type === 'draw' ? { id: ++n.current, from: d, to: area } : { id: ++n.current, from: area, to: x });
    }
    if (add.length) setFlights((cur) => [...cur, ...add].slice(-6));
  }, [view, deck, discard]);

  return (
    <group>
      <Pile count={view.deckSize} top={back} position={deck} label={t('board.deckPile', { n: view.deckSize })} />
      <Pile
        count={view.discard.length}
        top={face}
        position={discard}
        label={topDef ? t('board.discardPileTop', { n: view.discard.length, card: cardName(topDef) }) : t('board.discardPile', { n: view.discard.length })}
      />
      {flights.map((f) => (
        <FlyingCard key={f.id} f={f} back={back} done={() => setFlights((cur) => cur.filter((x) => x.id !== f.id))} />
      ))}
    </group>
  );
}
