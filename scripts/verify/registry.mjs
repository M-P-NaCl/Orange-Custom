export const AREAS = ['library', 'workshop', 'map', 'graph', 'sandbox', 'lobby', 'play', 'presentation', 'network', 'sharing', 'photon', 'ai', 'music', 'sound'];
export const GROUPS = {
  'app-library': ['library'], 'app-workshop': ['workshop'], 'app-map': ['map'],
  'app-sandbox': ['sandbox'], 'app-lobby': ['lobby'], 'app-network': ['network'],
  'app-mobile': ['network'], 'app-shell': ['play'], 'app-play': ['play'],
  'presentation-data': ['presentation'], 'presentation-choice': ['presentation'],
  'presentation-layout': ['presentation'], 'presentation-frames': ['presentation'],
  'presentation-graph': ['presentation'],
  'functional-profile': ['play'],
  'graph-files': ['graph'], 'graph-edit': ['graph'], 'graph-config': ['graph'],
  'node-catalog': ['graph'], 'room-share': ['sharing'], photon: ['photon'],
  ai: ['ai'], music: ['music'], sound: ['sound'],
};
export const fileOf = group => `tests/e2e/${group}.spec.ts`;
export const ALIASES = {
  app: Object.keys(GROUPS).filter(g => g.startsWith('app-')),
  presentation: Object.keys(GROUPS).filter(g => g.startsWith('presentation-')),
  graph: Object.keys(GROUPS).filter(g => g.startsWith('graph-')),
};
export const SMOKE = ['app-workshop', 'app-sandbox', 'app-network', 'app-play'];
// These contracts require the real presentation pipeline. Importing an engine
// fixture or touching shared types must not schedule them for ordinary changes.
export const SPECIALIZED = new Set(['presentation-data', 'presentation-choice', 'presentation-layout', 'presentation-frames', 'presentation-graph', 'music', 'sound']);
export const isPresentationCSS = path => /^src\/(styles|minimal|theme-dark)\.css$|^src\/components\/(game-presentation|game-stage)\.css$/.test(path);
export function specializedFor(path, motionChanged = false) {
  if (!/^(src|public)\//.test(path)) return [];
  const selected = new Set();
  if (/music|Music/.test(path)) selected.add('music');
  if (/sound|Sound|\/sfx\//.test(path)) selected.add('sound');
  if (/presentationQueue|useGamePresentation|useSynchronizedPresentation|playbackSteps|presentationState|presentationPace|GamePresentation|PresentationDice/.test(path) || (isPresentationCSS(path) && motionChanged)) {
    for (const group of SPECIALIZED) selected.add(group);
  } else {
    if (/useBoardCamera/.test(path)) for (const group of ['presentation-layout', 'presentation-frames']) selected.add(group);
    if (isPresentationCSS(path) || /\/components\/(Board|PanelGlyph|Card|HandCard|CharacterCard|ContentDetails|NameRuby|FlavorText|GameHand|GameActions|Play\.)|\/shared\/mapLayout/.test(path)) selected.add('presentation-layout');
    if (/\/components\/(CardChoice|GameHand|GameActions|Play\.)/.test(path)) selected.add('presentation-choice');
  }
  return [...selected];
}
export const GLOBAL = /^(package(?:-lock)?\.json|(?:tsconfig|vite\.config|vitest\.config|playwright\.config)\.[^/]+|scripts\/verify(?:\.mjs|\/)|tests\/e2e\/(?:fixtures|reporter)\.ts$)/;
export function areasFor(path) {
  if (path.startsWith('src/shared/text/')) return [];
  if (/^src\/engine\//.test(path)) return ['sandbox', 'play', 'presentation', 'network'];
  if (path === 'src/shared/types.ts' || /^(server\/|src\/shared\/(?:content|versions|sample|matchSettings|presentationState|turnOrder))/.test(path)) return [...AREAS];
  if (/photon/i.test(path)) return ['photon', 'network'];
  if (/music/i.test(path)) return ['music'];
  if (/sound|\/sfx\//i.test(path)) return ['sound'];
  if (/aiEffects|\/ai\.|AiComposer|\/Ai[A-Z]/.test(path)) return ['ai'];
  if (/^src\/shared\/graph\/|^src\/workshop\/(?:Graph|graph|Node|node|EffectEditor|portHelp)/.test(path)) return ['graph', 'workshop', 'sandbox'];
  if (/mapEditing|mapLayout|mapWorkspace|MapEditor|MapCanvas/.test(path)) return ['map', 'sandbox'];
  if (/RoomSharing|roomSharing/.test(path)) return ['sharing', 'network'];
  if (/^src\/components\/(?:Card|HandCard|CharacterCard|ContentDetails|FlavorText|NameRuby|Reference)/.test(path)) return ['library', 'workshop', 'play', 'sandbox'];
  if (/^src\/components\/(?:Board|PanelGlyph)/.test(path)) return ['map', 'play', 'sandbox'];
  if (/DeckPresets|deckPresets|MatchSettings|Lobby/.test(path)) return ['lobby'];
  if (/^src\/workshop\/GameSandbox/.test(path)) return ['sandbox'];
  if (/^src\/workshop\/Workshop\.tsx/.test(path)) return ['workshop', 'library', 'map', 'graph', 'sandbox'];
  if (/^src\/workshop\/(?:WorkshopFilters|ImportPicker|copyWorks)|^src\/client\/importPlan|^src\/shared\/(?:importPlan|packLock|workshopQuery)/.test(path)) return ['library'];
  if (/^src\/workshop\//.test(path)) return ['workshop', 'library'];
  if (/presentation|Presentation|playbackSteps|useBoardCamera/.test(path)) return ['presentation', 'play'];
  if (/^src\/client\/useRoom|^src\/guest/.test(path)) return ['network', 'sharing', 'play'];
  if (/^src\/components\//.test(path)) return ['play', 'lobby', 'sandbox'];
  // FB-104 / FB-109（真人 2026-11-25 01:09 与 01:21）：这两份只是「文字／种类 → 色相」的界面表，
  // 走 shared 那条兜底会把全部区域带上；实际落点在作品库、工坊、卡组与对局卡面这几处。
  // 演出那一侧（出卡那块卡面）由同批改动的 game-presentation.css 经 specializedFor 选中 presentation-layout。
  if (path === 'src/shared/tagPalette.ts') return ['library', 'workshop'];
  if (path === 'src/shared/cardTypePalette.ts') return ['library', 'workshop', 'play', 'sandbox'];
  if (/^src\/shared\//.test(path)) return [...AREAS];
  if (/^src\/|^public\/|\.html$/.test(path)) return [...AREAS];
  return [];
}
export function validateRegistry(files) {
  const actual = files.filter(p => /^tests\/e2e\/.*\.spec\.ts$/.test(p));
  const expected = Object.keys(GROUPS).map(fileOf);
  const missing = expected.filter(p => !actual.includes(p));
  const unknown = actual.filter(p => !expected.includes(p));
  if (missing.length || unknown.length) throw new Error(`E2E registry mismatch: missing [${missing}], unregistered [${unknown}]`);
}
