#!/usr/bin/env node
const fs = require('fs').promises;
const path = require('path');

const root = path.join(__dirname, '..');

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walk(fullPath));
    } else {
      files.push(fullPath);
    }
  }

  return files;
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

function isFileLikeReference(value) {
  if (typeof value !== 'string' || value.trim() === '') return false;
  if (!value.includes('/') && !value.includes('.')) return false;
  if (/^[A-Za-z][A-Za-z0-9_]*$/.test(value)) return false;
  return true;
}

function toAbsoluteCatalogPath(catalogPath, reference) {
  const normalized = reference.replace(/^\/+/, '');
  if (normalized.startsWith('assets/')) {
    return path.join(root, normalized);
  }

  return path.join(path.dirname(catalogPath), normalized);
}

async function validateCatalog(catalogPath) {
  const catalog = await readJson(catalogPath);
  const errors = [];

  if (!catalog.id) errors.push('missing id');
  if (!catalog.modelPath) errors.push('missing modelPath');
  if (catalog.modelPath) {
    const modelPath = toAbsoluteCatalogPath(catalogPath, catalog.modelPath);
    try {
      await fs.access(modelPath);
    } catch {
      errors.push(`missing modelPath target: ${catalog.modelPath}`);
    }

    if (catalog.modelPath.endsWith('.obj')) {
      const mtlPath = modelPath.replace(/\.obj$/i, '.mtl');
      try {
        await fs.access(mtlPath);
      } catch {
        errors.push(`missing companion material file: ${path.relative(root, mtlPath)}`);
      }
    }
  }

  const textures = catalog.textures || {};
  for (const [slot, reference] of Object.entries(textures)) {
    if (!isFileLikeReference(reference)) continue;
    const texturePath = toAbsoluteCatalogPath(catalogPath, reference);
    try {
      await fs.access(texturePath);
    } catch {
      errors.push(`missing textures.${slot} target: ${reference}`);
    }
  }

  return errors;
}

async function main() {
  const assetsDir = path.join(root, 'assets');
  const catalogs = (await walk(assetsDir)).filter((file) => file.endsWith('.scene.json'));
  const errors = [];

  for (const catalogPath of catalogs) {
    const catalogErrors = await validateCatalog(catalogPath);
    for (const error of catalogErrors) {
      errors.push(`${path.relative(root, catalogPath)}: ${error}`);
    }
  }

  if (errors.length > 0) {
    console.error('Scene catalog validation failed:');
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exit(1);
  }

  console.log(`Validated ${catalogs.length} scene catalog(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
