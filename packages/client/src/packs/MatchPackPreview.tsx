// A lobby match's custom cards, before joining (specs/012-card-creator US7): fetched from the server, shown with
// the host's deck mode; joining from here confirms the player has seen them.
import { useEffect, useState } from 'react';
import type { CustomCardsConfig } from '@wizwar/engine';
import type { MatchSummary } from '../net';
import { t } from '../i18n';
import { Button } from '../ui';
import PackPreview from './PackPreview';
import { matchCards } from './packApi';

export default function MatchPackPreview({ match, join, onJoin, onClose }: { match: MatchSummary; join: boolean; onJoin: () => void; onClose: () => void }) {
  const [cfg, setCfg] = useState<CustomCardsConfig | null>(null);
  useEffect(() => void matchCards(match.id).then(setCfg), [match.id]);
  if (!cfg || !match.custom) return null;
  return (
    <PackPreview
      pack={{ ...cfg.pack, code: match.custom.code }}
      mode={{ mode: cfg.mode, replaces: cfg.replaces }}
      onClose={onClose}
      actions={
        join ? (
          <>
            <p className="pack-join">{t('packs.join.body', { name: match.custom.name, author: match.custom.author, n: match.custom.count })}</p>
            <Button className="primary" onClick={onJoin}>
              {t('packs.join.confirm')}
            </Button>
          </>
        ) : undefined
      }
    />
  );
}
