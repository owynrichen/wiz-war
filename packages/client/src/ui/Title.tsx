import { artFor, artUrl } from '@wizwar/engine/src/art.js';
import { t } from '../i18n';

/**
 * The Wiz-War title: its own replaceable layer (wiz-war-830.7.5.9), never baked into a background or panel. Shows the
 * painted logo when the art manifest has one (ui:title, assets/ui/title.webp), else the name in the display face.
 */
export function Title({ level = 1, className }: { level?: 1 | 2; className?: string }) {
  const art = artFor('ui', 'title');
  const H = level === 1 ? 'h1' : 'h2';
  return (
    <H className={['ui-title', className].filter(Boolean).join(' ')}>
      {art?.image ? <img className="ui-title-img" src={artUrl(art.image, art)} alt={t('ui.title.alt')} /> : <span className="ui-title-text">{t('ui.title.text')}</span>}
    </H>
  );
}
