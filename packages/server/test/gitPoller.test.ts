import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs without types (deploy/k8s/argocd/git-poller.mjs)
import { moved, parseRefs, parseWatch } from '../../../deploy/k8s/argocd/git-poller.mjs';

// wiz-war-czh.27: the in-cluster git poller that refreshes Argo CD instead of a webhook

describe('git poller', () => {
  it('reads the watch list', () => {
    expect(parseWatch('main=a, b;staging-deploy=c')).toEqual({ main: ['a', 'b'], 'staging-deploy': ['c'] });
  });

  it('parses branch tips from a ref advertisement', () => {
    const a = '1'.repeat(40);
    const b = '2'.repeat(40);
    const text = `001e# service=git-upload-pack\n0000015b${a} HEAD\0multi_ack symref=HEAD:refs/heads/main\n003f${a} refs/heads/main\n0049${b} refs/heads/staging-deploy\n003e${b} refs/tags/v1\n0000`;
    expect(parseRefs(text)).toEqual({ main: a, 'staging-deploy': b });
  });

  it('refreshes only branches that moved, never on the first look', () => {
    expect(moved({}, { main: 'x' }, ['main'])).toEqual([]);
    expect(moved({ main: 'x', s: 'y' }, { main: 'z', s: 'y' }, ['main', 's'])).toEqual(['main']);
  });
});
