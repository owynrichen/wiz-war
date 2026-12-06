// The one-time "consider 2D" dialog (wiz-war-egf), loaded only when it is shown (viewHint.ts decides when).
import { Dialog } from './ui';
import { registerMessages, t } from './i18n';
import enSettings from '../../../data/locales/en.settings.json';
import './viewHint.css';

registerMessages(enSettings);

export default function ViewHintDialog({ onChoose }: { onChoose: (view: '2d' | '3d') => void }) {
  return (
    <Dialog
      open
      onClose={() => onChoose('3d')}
      title={t('viewHint.title')}
      actions={
        <>
          <button className="view-hint-keep" onClick={() => onChoose('3d')}>
            {t('viewHint.keep3d')}
          </button>
          <button className="primary view-hint-2d" autoFocus onClick={() => onChoose('2d')}>
            {t('viewHint.use2d')}
          </button>
        </>
      }
    >
      <div className="view-hint">
        <p>{t('viewHint.body')}</p>
        <p>{t('viewHint.later')}</p>
        <ul>
          <li>
            <span className="view-hint-toggle" role="img" aria-label={t('viewHint.toggleLabel')}>
              <span className="chip on">2D</span>
              <span className="chip">3D</span>
            </span>
            {t('viewHint.inGame')}
          </li>
          <li>{t('viewHint.settings', { tab: t('settings.tab.graphics'), setting: t('settings.graphics.board3d') })}</li>
        </ul>
      </div>
    </Dialog>
  );
}
