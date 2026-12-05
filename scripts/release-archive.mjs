import { existsSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { root } from './android/common.mjs';

// Every new package keeps only the newest three releases side by side; everything older moves
// into release/previous/ so the release folder stays readable. Unpacked release directories are
// the person's own and never move.
const ARTIFACT = /^OrangeCustom-([0-9]+\.[0-9]+\.[0-9]+(?:-preview\.[0-9]+)?)-(win-x64|android-arm64-v8a|release)(\..*)?$/;

export function order(version) {
  const match = /^([0-9]+)\.([0-9]+)\.([0-9]+)(?:-preview\.([0-9]+))?$/.exec(version);
  if (!match) throw new Error(`Release version out of order rules: ${version}`);
  const [major, minor, patch, preview] = match.slice(1).map(value => value === undefined ? undefined : Number(value));
  return major * 100000000 + minor * 1000000 + patch * 10000 + (preview ?? 9999);
}

// Pure planning step: which versions stay, and which files of older versions move away.
export function planArchive(entries, keep = 3) {
  const versions = new Map();
  for (const entry of entries) {
    const match = ARTIFACT.exec(entry.name);
    if (!match) continue;
    const version = match[1];
    if (!versions.has(version)) versions.set(version, []);
    versions.get(version).push(entry.name);
  }
  const known = [...versions.keys()].sort((a, b) => order(b) - order(a));
  const retained = known.slice(0, keep);
  const moves = known.slice(keep).flatMap(version => versions.get(version).map(name => ({ version, file: name })));
  return { versions: known, retained, archived: retained.slice(-1)[0] ?? null, moves };
}

export function archiveOldReleases({ releaseDir = resolve(root, 'release'), keep = 3, log = console.log } = {}) {
  if (!existsSync(releaseDir)) return { retained: [], moves: [] };
  const entries = readdirSync(releaseDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name !== 'previous')
    .map(entry => ({ name: entry.name }));
  const plan = planArchive(entries, keep);
  const previous = join(releaseDir, 'previous');
  for (const move of plan.moves) {
    mkdirSync(previous, { recursive: true });
    renameSync(join(releaseDir, move.file), join(previous, move.file));
  }
  if (plan.moves.length) log(`release/previous/: ${plan.moves.length} older artifact(s) moved out; release/ keeps ${plan.retained.join(', ') || 'nothing'}.`);
  return plan;
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  const keep = Number(process.argv.find(value => /^\d+$/.test(value)) ?? 3);
  archiveOldReleases({ keep });
  for (const entry of readdirSync(resolve(root, 'release'), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(resolve(root, 'release'), entry.name);
    console.log(`${entry.isDirectory() ? 'dir ' : 'file'} ${entry.name}${entry.isDirectory() ? '' : ` (${statSync(path).size} bytes)`}`);
  }
}