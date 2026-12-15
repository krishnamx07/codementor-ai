import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import ArchitectureFlow from './ArchitectureFlow';
import './flowchart.css';

export const architectureGuidance = [
  'Show the high-level architecture supported by the retrieved code.',
  'Start with a single fenced architecture block containing valid JSON in this format:',
  '{"components":[{"name":"Component","description":"Its role"}],"connections":[{"from":"Component","to":"Other component","label":"What flows between them"}]}',
  'Use 2–8 components when supported and exact component names in the connections.',
  'Use short labels, list only evidenced connections, then explain the main flow in Markdown with relevant file paths.',
  'Also include a journey object with summary (one sentence explaining the benefit) and steps (3–6 ordered objects with component, title, and description).',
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
    const { components, connections, journey } = JSON.parse(text);
    if (!Array.isArray(components) || !components.length || components.length > 10 ||
        !Array.isArray(connections) || connections.length > 20) return null;
    const validText = (value, length) => typeof value === 'string' && !!value.trim() && value.length <= length;
    if (!components.every(item => item && validText(item.name, 100) && validText(item.description, 350))) return null;
    const names = new Set(components.map(item => item.name));
    if (names.size !== components.length || !connections.every(item =>
      item && names.has(item.from) && names.has(item.to) && validText(item.label, 180))) return null;
    const validJourney = journey && validText(journey.summary, 320) &&
      Array.isArray(journey.steps) && journey.steps.length >= 3 && journey.steps.length <= 6 &&
      journey.steps.every(step => step && names.has(step.component) &&
        validText(step.title, 100) && validText(step.description, 280));
    return { components, connections, journey: validJourney ? journey : null };
  } catch {
    return null;
  }
}

export default function AnswerMarkdown({ text, assistant = true }) {
  const standaloneModel = assistant && text.trimStart().startsWith('{') && parseArchitecture(text);
  if (standaloneModel) return <ArchitectureFlow model={standaloneModel} />;

  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    pre({ node, children }) {
      const code = node.children[0];
      const language = code?.properties?.className || [];
      const content = code?.children?.map(child => child.value || '').join('') || '';
      const isArchitectureBlock = language.includes('language-architecture');
      const isJsonBlock = language.length === 0 || language.includes('language-json');
      if (assistant && (isArchitectureBlock || (isJsonBlock && content.trimStart().startsWith('{')))) {
        const model = parseArchitecture(content);
        if (model) return <ArchitectureFlow model={model} />;
      }
      const boxArt = /[\u2500-\u257f]/.test(content) ||
        (/(?:\+[-=]{3,}\+|[┌┐└┘])/u.test(content) && /(?:-->|→)/u.test(content));
      if (assistant && (boxArt || isArchitectureBlock)) {
        return <details className="raw-diagram">
          <summary>{boxArt ? 'View original text diagram' : 'View diagram data'}</summary>
          <pre tabIndex={0}>{children}</pre>
        </details>;
      }
      return <pre>{children}</pre>;
    },
  }}>{text}</ReactMarkdown>;
}
