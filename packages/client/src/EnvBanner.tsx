import { t } from './i18n';

/** The deployment the server says this is (`<meta name="wizwar-env">`, set only off prod), e.g. `staging`. */
export const siteEnv = () => document.querySelector<HTMLMetaElement>('meta[name="wizwar-env"]')?.content ?? '';

/** A small fixed banner on staging so nobody mistakes it for the real site (wiz-war-czh.2). */
export function EnvBanner() {
  if (siteEnv() !== 'staging') return null;
  return (
    <div className="env-banner" role="note" data-testid="env-banner">
      {t('app.stagingBanner')}
    </div>
  );
}
