// Settings → Offline play (specs/017-offline-play): install the app; the offline packs join in phase 4.
import { t } from '../i18n';
import { Button } from '../ui';
import { promptInstall, swActive, useInstallState } from './pwa';

export default function OfflineSettings() {
  const install = useInstallState();
  return (
    <>
      <div className="settings-row">
        <h3 className="settings-heading">{t('settings.offline.install')}</h3>
        {install === 'installed' && <p className="muted small">{t('settings.offline.installed')}</p>}
        {install === 'prompt' && (
          <>
            <p className="muted small">{t('settings.offline.installNote')}</p>
            <Button onClick={() => void promptInstall()}>{t('settings.offline.installButton')}</Button>
          </>
        )}
        {install === 'ios' && (
          <>
            <p className="muted small">{t('settings.offline.iosHint')}</p>
            <p className="muted small">{t('settings.offline.iosKeep')}</p>
          </>
        )}
        {install === 'none' && <p className="muted small">{t('settings.offline.installUnavailable')}</p>}
      </div>
      <p className="muted small" role="status">
        {t(swActive() ? 'settings.offline.shellReady' : 'settings.offline.shellNotReady')}
      </p>
    </>
  );
}
