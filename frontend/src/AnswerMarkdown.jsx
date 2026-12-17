import ReactMarkdown from 'react-markdown';
import noteTableLabels from './noteTableLabels';
import remarkGfm from 'remark-gfm';
import ArchitectureFlow from './ArchitectureFlow';
import './flowchart.css';

export const architectureGuidance = [
  'Show the high-level architecture supported by the retrieved code.',
  'Start with a single fenced architecture block containing valid JSON in this format:',
  '{"components":[{"name":"Component","description":"Its role"}],"connections":[{"from":"Component","to":"Other component","label":"What flows between them"}]}',
  'Use 2–8 components when supported and exact component names in the connections.',
  'Use short labels, list only evidenced connections, then explain the main flow in Markdown with relevant file paths.',
  'Inside that same JSON object, add a top-level "journey" property with summary and steps (3–6 ordered objects with component, title, and description). Never emit a separate journey block or heading.',
  'Use exact component names for component, even if the same component appears twice. Use concrete action titles and one short sentence per step.',
  'Follow one real task from the person’s first action to the outcome they see. Describe what is sent, processed, stored, or returned where evidenced.',
  'Check the project overview and the implementation so major services are included. Use examples specific to the project.',
  'Do not output ASCII art, box drawing, Mermaid, or invented components.',
].join('\n');

export function isArchitectureQuestion(question) {
  return /\b(?:architecture|system design|component diagram|how (?:the |this )?(?:components|services) (?:communicate|interact))\b/i.test(question);
}

function parseArchitecture(text) {
  try {
    const data = JSON.parse(text);
    if (Array.isArray(data?.steps) || Array.isArray(data?.journey?.steps) && !Array.isArray(data.components)) {
      const journey = data.journey || data;
      const steps = journey.steps.filter(step =>
        [step?.component, step?.title, step?.description].every(value => typeof value === 'string' && value.trim())
      ).slice(0, 6);
      return steps.length ? {
        components: [],
        connections: [],
        journey: { summary: typeof journey.summary === 'string' ? journey.summary : '', steps },
      } : null;
    }
    if (!Array.isArray(data?.components) || !Array.isArray(data.connections)) return null;
    const clean = value => typeof value === 'string' ? value.trim() : '';
    const names = new Map();
    const components = [];
    for (const item of data.components) {
      const name = clean(item?.name).slice(0, 100);
      if (!name || names.has(name.toLowerCase())) continue;
      names.set(name.toLowerCase(), name);
      components.push({ name, description: clean(item.description).slice(0, 350) });
      if (components.length === 10) break;
    }
    if (!components.length) return null;
    const resolve = value => names.get(clean(value).slice(0, 100).toLowerCase());
    const connections = data.connections.flatMap(item => {
      const from = resolve(item?.from);
      const to = resolve(item?.to);
      return from && to ? [{ from, to, label: clean(item.label).slice(0, 180) || 'Connects to' }] : [];
    }).slice(0, 20);
    const journey = data.journey;
    const validJourney = journey && validText(journey.summary, 320) &&
      Array.isArray(journey.steps) && journey.steps.length >= 3 && journey.steps.length <= 6 &&
      journey.steps.every(step => step && resolve(step.component) &&
        validText(step.title, 100) && validText(step.description, 280));
    function validText(value, max) { return clean(value).length > 0 && clean(value).length <= max; }
    return { components, connections, journey: validJourney ? journey : null };
  } catch {
    return null;
  }
}

function looksLikeArchitecture(text) {
  return /^\s*\{/.test(text) && (
    /"components"\s*:/.test(text) && /"connections"\s*:/.test(text) ||
    /"steps"\s*:/.test(text) && /"component"\s*:/.test(text) &&
      (/"summary"\s*:/.test(text) || /"journey"\s*:/.test(text))
  );
}

function leadingObjectEnd(text) {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return i + 1;
  }
  return 0;
}

function DiagramUnavailable() {
  return <p role="status">CodeMentor couldn’t render this diagram. Ask for the architecture again to retry.</p>;
}

export default function AnswerMarkdown({ text, assistant = true, note = false }) {
  if (assistant) {
    text = text.replace(/^#{1,6}[ \t]+Journey object[ \t]*\r?\n(?=\s*(?:\x60{3}[^\n]*\n\s*)?\{\s*"(?:summary|steps|journey)"\s*:)/gim, '');
  }
  if (assistant && looksLikeArchitecture(text)) {
    const end = leadingObjectEnd(text);
    const model = end && parseArchitecture(text.slice(0, end));
    return <>
      {model ? <ArchitectureFlow model={model} /> : <DiagramUnavailable />}
      {end > 0 && <AnswerMarkdown note={note} text={text.slice(end).trimStart()} />}
    </>;
  }

  return <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={note ? [noteTableLabels] : []} components={{
    pre({ node, children }) {
      const code = node.children[0];
      const language = code?.properties?.className || [];
      const content = code?.children?.map(child => child.value || '').join('') || '';
      const isArchitectureBlock = language.some(value => /^language-(architecture|journey)$/i.test(value));
      if (assistant && (isArchitectureBlock || looksLikeArchitecture(content))) {
        const model = parseArchitecture(content);
        return model ? <ArchitectureFlow model={model} /> : <DiagramUnavailable />;
      }
      const boxArt = /[\u2500-\u257f]/.test(content) ||
        (/(?:\+[-=]{3,}\+|[┌┐└┘])/u.test(content) && /(?:-->|→)/u.test(content));
      if (assistant && boxArt) {
        return <details className="raw-diagram">
          <summary>View original text diagram</summary>
          <pre tabIndex={0}>{children}</pre>
        </details>;
      }
      return <pre>{children}</pre>;
    },
  }}>{text}</ReactMarkdown>;
}
