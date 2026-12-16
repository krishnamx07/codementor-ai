const setupIntent = /\b(?:getting started|quick[- ]?start|how (?:do i|to) (?:set up|install|run|start) (?:this|the) (?:project|app|repo(?:sitory)?)|how to set up and run this project)\b/i;
const overviewIntent = /\b(?:project overview|summarize (?:this|the) (?:project|repo(?:sitory)?|codebase)|what (?:is|does) (?:this|the) (?:project|repo(?:sitory)?|app|codebase)(?: about| do)?\b)/i;
const setupHeading = /\b(?:quick[- ]?start|getting started|set[ -]?up|install(?:ation)?|prerequisites|requirements|usage|run(?:ning)?|configuration|environment variables)\b/i;
const setupDoc = /(?:^|\/)(?:quick[-_ ]?start|getting[-_ ]started|installation|setup|usage|configuration|prerequisites)(?:[._/-]|$)/i;
const config = /(?:^|\/)(?:package\.json|pyproject\.toml|requirements[^/]*\.txt|Pipfile|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|(?:docker-)?compose\.ya?ml|Dockerfile|Makefile)$/i;
const ancillary = /(?:^|\/)(?:\.github|tests?|__tests__|specs?|fixtures?|examples?|mocks?|third[-_ ]party)(?:[./_-]|$)|(?:^|[\/_-])(?:licen[cs]es?|ofl|copying)(?:[./_-]|$)|(?:^|\/)[^/]+[._-](?:test|spec)\.[^/]+$/i;

function isOverviewDoc(path) {
  return /^(?:readme(?:\.(?:md|mdx|txt))?|docs\/(?:index|overview|introduction)\.(?:md|mdx|txt))$/i.test(path);
}

function rankPath(path) {
  return path.split('/').length;
}

function setupReadme(content) {
  const sections = content.split(/(?=^#{1,6}[ \t]+\S)/m);
  const setupSections = sections.filter(section => setupHeading.test(section.split('\n', 1)[0]));
  return [
    content.slice(0, 850),
    ...setupSections.slice(0, 4).map(section => section.slice(0, 850)),
  ].join('\n\n').slice(0, 4500);
}

export function projectIntent(question) {
  if (/\bReferenced file:/i.test(question)) return null;
  if (setupIntent.test(question)) return 'setup';
  if (overviewIntent.test(question)) return 'overview';
  return null;
}

export function projectContext(files, intent, matches) {
  const available = files.filter(file => file.content.trim() && !ancillary.test(file.path));
  const isSetup = intent === 'setup';
  const firstFolder = available[0]?.path.split('/')[0];
  const root = firstFolder && available.every(file => file.path.startsWith(firstFolder + '/')) ? firstFolder + '/' : '';
  const overview = available.filter(file => isOverviewDoc(file.path.slice(root.length)))
    .sort((a, b) => rankPath(a.path) - rankPath(b.path));
  const manifests = available.filter(file => config.test(file.path)).sort((a, b) => rankPath(a.path) - rankPath(b.path));
  const guides = isSetup ? available.filter(file => setupDoc.test(file.path) && /\.(?:md|mdx|txt|rst)$/i.test(file.path))
    .sort((a, b) => rankPath(a.path) - rankPath(b.path)) : [];
  const scripts = isSetup ? available.filter(file => /(?:^|\/)(?:install|setup|start|run|build-and-install)\.(?:sh|ps1|bat|py)$/i.test(file.path))
    .sort((a, b) => rankPath(a.path) - rankPath(b.path)) : [];
  const context = [
    ...overview.slice(0, 2).map(file => ({ path: file.path, text: isSetup ? setupReadme(file.content) : file.content.slice(0, 4100) })),
    ...guides.slice(0, 2).map(file => ({ path: file.path, text: file.content.slice(0, 2500) })),
    ...manifests.slice(0, 3).map(file => ({ path: file.path, text: file.content.slice(0, 1800) })),
    ...scripts.slice(0, 2).map(file => ({ path: file.path, text: file.content.slice(0, 1800) })),
  ];
  const seen = new Set(context.map(item => item.path));
  for (const match of matches) {
    if (context.length >= 8) break;
    if (seen.has(match.path) || ancillary.test(match.path)) continue;
    seen.add(match.path);
    context.push({ path: match.path, text: match.text });
  }
  return context.length ? context : matches.slice(0, 5).map(({ path, text }) => ({ path, text }));
}
