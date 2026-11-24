import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, relative, dirname } from 'node:path';
import ts from 'typescript';
import { AREAS, GROUPS, ALIASES, SMOKE, GLOBAL, fileOf, areasFor, validateRegistry } from './registry.mjs';
export const SCHEMA = 1;
export const hash = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
export const changedSince = (before, after) => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(p => before[p] !== after[p]);
export function dependencies(files, read = p => readFileSync(p, 'utf8')) {
  const known = new Set(files), graph = new Map();
  for (const path of files.filter(p => /\.[cm]?[jt]sx?$/.test(p))) {
    const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true);
    const deps = new Set();
    function visit(node) {
      const target = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ? node.moduleSpecifier
        : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === 'require') ? node.arguments[0] : null;
      if (target && ts.isStringLiteralLike(target) && target.text.startsWith('.')) {
        const base = relative(process.cwd(), resolve(dirname(path), target.text)).replaceAll('\\', '/');
        const hit = [base, ...['.ts', '.tsx', '.js', '.mjs', '.json', '.css', '/index.ts', '/index.tsx'].map(ext => base + ext)].find(p => known.has(p));
        if (hit) deps.add(hit);
      }
      ts.forEachChild(node, visit);
    }
    visit(source); graph.set(path, deps);
  }
  return graph;
}
export function closure(paths, graph) {
  const found = new Set(paths), queue = [...paths];
  while (queue.length) for (const p of graph.get(queue.pop()) ?? []) if (!found.has(p)) { found.add(p); queue.push(p); }
  return found;
}
export function plan({ files, changed, graph = new Map(), full = false, quick = false, areas = [], manual = [], grep = '' }) {
  validateRegistry(files);
  for (const area of areas) if (!AREAS.includes(area)) throw new Error(`Unknown area: ${area}`);
  const expanded = manual.flatMap(g => ALIASES[g] ?? [g]);
  for (const group of expanded) if (!GROUPS[group]) throw new Error(`Unknown suite: ${group}`);
  if (full && (quick || areas.length || manual.length || grep)) throw new Error('--full cannot be combined with narrowing options');
  const selectedAreas = new Set(areas), reasons = [], chosen = new Set(expanded);
  let all = full;
  for (const path of changed) {
    if (GLOBAL.test(path) || /^(scripts\/(?:build|package)|[^/]+\.config\.)/.test(path)) { all = true; reasons.push([path, 'verification/build configuration: all regions']); }
    const direct = Object.keys(GROUPS).find(g => fileOf(g) === path);
    if (direct) chosen.add(direct);
    const impacted = /^(src|server|public)\/|\.html$/.test(path) ? areasFor(path) : [];
    for (const area of impacted) selectedAreas.add(area);
    if (impacted.length) reasons.push([path, impacted.join(', ')]);
    if (!impacted.length && !direct && !path.startsWith('src/shared/text/') && !/^(tests\/|docs\/|tools\/|scripts\/)|^(AGENTS\.md|README\.md|.*\.md)$/.test(path) && !GLOBAL.test(path)) { all = true; reasons.push([path, 'unclassified input: conservative full coverage']); }
    if (/^tests\/e2e\//.test(path) && !direct) all = true;
  }
  for (const group of Object.keys(GROUPS)) {
    const imported = closure([fileOf(group)], graph);
    if (changed.some(p => imported.has(p) && !p.startsWith('src/shared/text/'))) chosen.add(group);
  }
  if (all) for (const a of AREAS) selectedAreas.add(a);
  if (!manual.length || all) for (const [group, owners] of Object.entries(GROUPS)) if (owners.some(a => selectedAreas.has(a))) chosen.add(group);
  const unitFiles = files.filter(p => /^tests\/.*\.test\.ts$/.test(p));
  const units = unitFiles.filter(p => all || areas.length || changed.some(c => closure([p], graph).has(c)));
  // Non-import dependencies: CSS, static assets, dynamically resolved data.
  if (changed.some(p => /^public\/|\.css$/.test(p))) units.push(...unitFiles.filter(p => /sound|music|visual|tile|text/.test(p)));
  if (changed.some(p => /^tests\/fixtures\//.test(p))) units.push(...unitFiles);
  if (changed.some(p => areasFor(p).length === AREAS.length)) units.push(...unitFiles);
  // Deleted inputs have no current graph edges. Do not infer their consumers vanished.
  if (changed.some(p => !files.includes(p) && /^(src|server|tests|public)\//.test(p))) {
    for (const g of Object.keys(GROUPS)) chosen.add(g);
    units.push(...unitFiles);
    reasons.push(['deleted input', 'all current tests']);
  }
  const smoke = !quick && !full && !manual.length && !grep && (chosen.size > 0 || changed.some(p => /^(src|server)\//.test(p))) ? SMOKE.filter(g => !chosen.has(g)) : [];
  if (manual.length) { chosen.clear(); for (const group of expanded) chosen.add(group); }
  return { all, quick, groups: quick ? [] : [...chosen].sort(), smoke: quick ? [] : smoke, units: [...new Set(units)].sort(), reasons, areas: [...selectedAreas].sort(), manual: !!(manual.length || grep), full, area: areas.length > 0 };
}
export function fingerprint(paths, snapshot, extra = '') {
  return hash([SCHEMA, process.version, process.platform, process.arch, extra, [...new Set(paths)].sort().map(p => [p, snapshot[p] ?? 'missing'])]);
}
export function groupInputs(group, files, graph) {
  const owners = GROUPS[group];
  return [...new Set([...closure([fileOf(group)], graph), ...files.filter(p => (/^(src|server|public)\//.test(p) || /\.html$/.test(p)) && areasFor(p).some(a => owners.includes(a))), ...files.filter(p => GLOBAL.test(p) || /^scripts\/build|^src\/shared\/text\//.test(p))])];
}
