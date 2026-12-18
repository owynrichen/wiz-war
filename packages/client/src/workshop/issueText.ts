// A validation issue as a sentence (specs/012-card-creator), shared by the editor and the preview.
import type { CustomIssue } from '@wizwar/engine';
import { t } from '../i18n';

/** An issue as a sentence: its field, then the problem. */
export function issueText(i: CustomIssue): string {
  const step = /\.steps\.(\d+)/.exec(i.field);
  const field = i.field.startsWith('params.')
    ? t(`workshop.param.${i.field.slice(7)}`)
    : step
      ? t('workshop.block.step', { n: Number(step[1]) + 1 })
      : i.field.endsWith('.target')
        ? t('workshop.block.target')
        : t(`workshop.field.${i.field.split('.')[0]}`);
  const p = i.params ?? {};
  const params = { ...p, ...(p.step ? { step: t(`workshop.block.do.${p.step}`) } : {}), ...(p.target ? { target: t(`workshop.block.target.${p.target}`) } : {}) };
  return t('workshop.issue', { field, problem: t(`workshop.issue.${i.key}`, params) });
}
