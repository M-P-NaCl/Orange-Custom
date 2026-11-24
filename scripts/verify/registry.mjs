export const AREAS = ['library', 'workshop', 'map', 'graph', 'sandbox', 'lobby', 'play', 'presentation', 'network', 'sharing', 'photon', 'ai', 'music', 'sound'];
export const GROUPS = {
  'app-library': ['library'], 'app-workshop': ['workshop'], 'app-map': ['map'],
  'app-sandbox': ['sandbox'], 'app-lobby': ['lobby'], 'app-network': ['network'],
  'app-mobile': ['network'], 'app-shell': ['play'], 'app-play': ['play'],
  'presentation-data': ['presentation'], 'presentation-choice': ['play', 'presentation'],
  'presentation-layout': ['play', 'presentation'], 'presentation-frames': ['presentation'],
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
export const SMOKE = ['app-workshop', 'app-sandbox', 'app-network', 'presentation-data'];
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
