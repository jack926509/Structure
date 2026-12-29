#!/usr/bin/env node
/**
 * Fail when a package.json runtime dependency is not imported by project source.
 * Uses only Node.js built-ins so CI does not need an extra tool.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.html',
]);

const SKIP_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'coverage',
  '.git',
]);

const IMPORT_SPECIFIER_PATTERN =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+|@import\s+(?:url\(\s*)?)['"]([^'"]+)['"]/g;

export function packageNameFromSpecifier(specifier) {
  if (
    !specifier ||
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('node:') ||
    specifier.startsWith('@/')
  ) {
    return null;
  }

  if (specifier.startsWith('@')) {
    const [scope, name] = specifier.split('/');
    return name ? `${scope}/${name}` : specifier;
  }

  return specifier.split('/')[0];
}

export function stripComments(source, extension) {
  let text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  if (extension === '.html') {
    text = text.replace(/<!--[\s\S]*?-->/g, '');
  }
  if (extension !== '.css' && extension !== '.html') {
    text = text.replace(/(^|[^:])\/\/.*$/gm, '$1');
  }
  return text;
}

export function collectSourceFiles(rootDir) {
  const files = [];

  function walk(currentDir) {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      if (SKIP_DIRECTORIES.has(entry.name) || entry.name.startsWith('.')) {
        continue;
      }

      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
        files.push(fullPath);
      }
    }
  }

  walk(rootDir);
  return files.sort();
}

export function collectImportedPackages(rootDir) {
  const imported = new Set();

  for (const filePath of collectSourceFiles(rootDir)) {
    const extension = path.extname(filePath);
    const source = stripComments(fs.readFileSync(filePath, 'utf8'), extension);
    IMPORT_SPECIFIER_PATTERN.lastIndex = 0;
    let match;
    while ((match = IMPORT_SPECIFIER_PATTERN.exec(source)) !== null) {
      const packageName = packageNameFromSpecifier(match[1]);
      if (packageName) {
        imported.add(packageName);
      }
    }
  }

  return imported;
}

export function findUnusedRuntimeDependencies(rootDir) {
  const packageJsonPath = path.join(rootDir, 'package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  const runtimeDependencies = Object.keys(packageJson.dependencies ?? {}).sort();
  const imported = collectImportedPackages(rootDir);
  return runtimeDependencies.filter((dependency) => !imported.has(dependency));
}

export function runCheck(rootDir = process.cwd()) {
  const unused = findUnusedRuntimeDependencies(rootDir);
  if (unused.length === 0) {
    return { ok: true, unused };
  }
  return { ok: false, unused };
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isDirectRun()) {
  const rootDir = path.resolve(process.argv[2] ?? process.cwd());
  const result = runCheck(rootDir);
  if (result.ok) {
    console.log('All runtime dependencies are imported by project source.');
    process.exit(0);
  }

  console.error('Unused runtime dependencies:');
  for (const dependency of result.unused) {
    console.error(`- ${dependency}`);
  }
  process.exit(1);
}
