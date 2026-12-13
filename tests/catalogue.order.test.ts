import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkOrder } from '../scripts/check-catalogue-order';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'order-'));
  dirs.push(dir);
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.test',
        '-c',
        'core.hooksPath=none',
        ...args,
      ],
      { cwd: dir, encoding: 'utf8' },
    );
  git('init', '-q');
  const commit = (...files: string[]) => {
    for (const file of files) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), file);
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'c');
  };
  commit('README.md');
  return { dir, commit, git };
}
const catalogueFiles = [
  'catalogue/DISPATCH.md',
  'catalogue/holdout.sha256',
  'catalogue/entries/main.yml',
];
const core = 'packages/core/src/index.ts';

describe('checkOrder', () => {
  it('is ok before any core commit', () => {
    const r = repo();
    expect(checkOrder(r.dir).ok).toBe(true);
  });

  it('is ok when the catalogue precedes the core', () => {
    const r = repo();
    r.commit(...catalogueFiles);
    r.commit(core);
    expect(checkOrder(r.dir).ok).toBe(true);
  });

  it('fails when the core comes first', () => {
    const r = repo();
    r.commit(core);
    r.commit(...catalogueFiles);
    expect(checkOrder(r.dir).ok).toBe(false);
  });

  it('fails when both arrive in one commit', () => {
    const r = repo();
    r.commit(...catalogueFiles, core);
    expect(checkOrder(r.dir).ok).toBe(false);
  });

  it('fails when an early core branch is merged after a later core commit', () => {
    const r = repo();
    r.git('checkout', '-q', '-b', 'early');
    r.commit('packages/core/src/early.ts');
    r.git('checkout', '-q', '-');
    r.commit(...catalogueFiles);
    r.commit(core);
    r.git('merge', '-q', '--no-ff', '-m', 'm', 'early');
    expect(checkOrder(r.dir).ok).toBe(false);
  });

  it('fails when the hold-out hash is rewritten after the core exists', () => {
    const r = repo();
    r.commit(...catalogueFiles);
    r.commit(core);
    writeFileSync(join(r.dir, 'catalogue/holdout.sha256'), 'rewritten');
    r.commit();
    expect(checkOrder(r.dir).ok).toBe(false);
  });

  it('is ok when entries are corrected after the core exists', () => {
    const r = repo();
    r.commit(...catalogueFiles);
    r.commit(core);
    writeFileSync(join(r.dir, 'catalogue/entries/main.yml'), 'corrected');
    r.commit();
    expect(checkOrder(r.dir).ok).toBe(true);
  });

  it('fails when the core exists and the hold-out hash is missing', () => {
    const r = repo();
    r.commit('catalogue/DISPATCH.md', 'catalogue/entries/main.yml');
    r.commit(core);
    expect(checkOrder(r.dir).detail).toContain('holdout.sha256');
  });
});
