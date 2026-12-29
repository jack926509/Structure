import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import {
  findUnusedRuntimeDependencies,
  packageNameFromSpecifier,
} from '../scripts/check-unused-runtime-deps.mjs';

const checkerPath = path.resolve('scripts/check-unused-runtime-deps.mjs');
const fixtureRoots: string[] = [];

function writeFixture(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), 'unused-runtime-deps-'));
  fixtureRoots.push(root);
  for (const [relativePath, contents] of Object.entries(files)) {
    const fullPath = path.join(root, relativePath);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, contents);
  }
  return root;
}

function runChecker(root: string) {
  return spawnSync(process.execPath, [checkerPath, root], {
    encoding: 'utf8',
  });
}

afterEach(() => {
  while (fixtureRoots.length > 0) {
    const root = fixtureRoots.pop();
    if (root) {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

describe('unused runtime dependency check', () => {
  it('passes for the current project', () => {
    expect(findUnusedRuntimeDependencies(process.cwd())).toEqual([]);
    const result = runChecker(process.cwd());
    expect(result.status).toBe(0);
  });

  it('fails when a runtime dependency is unused', () => {
    const root = writeFixture({
      'package.json': JSON.stringify({
        dependencies: {
          react: '^19.0.0',
          clsx: '^2.1.0',
        },
      }),
      'index.tsx': "import React from 'react';\n",
    });

    expect(findUnusedRuntimeDependencies(root)).toEqual(['clsx']);
    const result = runChecker(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('clsx');
  });

  it('treats subpath imports as usage of the runtime package', () => {
    const root = writeFixture({
      'package.json': JSON.stringify({
        dependencies: {
          'react-dom': '^19.0.0',
        },
      }),
      'index.tsx': "import ReactDOM from 'react-dom/client';\n",
    });

    expect(findUnusedRuntimeDependencies(root)).toEqual([]);
    expect(packageNameFromSpecifier('react-dom/client')).toBe('react-dom');
    expect(runChecker(root).status).toBe(0);
  });
});
