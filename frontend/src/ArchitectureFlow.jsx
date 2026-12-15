const nodeWidth = 148;
const nodeHeight = 58;
const columnGap = 24;
const rowGap = 50;
const inset = 18;
const feedbackLane = 104;

function usesSideLane(fromRow, toRow, step = 1) {
  return toRow !== fromRow + step;
}

const friendlyNames = new Map([
  ['frontend', 'What you see'],
  ['backend', 'Behind the scenes'],
  ['ai service', 'AI analysis'],
  ['repository', 'Data access'],
  ['database', 'Data storage'],
]);
const friendlyLinks = new Map([
  ['api calls', 'Sends requests'],
  ['jpa', 'Reads or saves data'],
  ['http', 'Sends information'],
]);

function layout({ components, connections }) {
  const incoming = new Set(connections.map(edge => edge.to));
  const levels = new Map();

  function place(names) {
    let row = 0;
    while (names.length) {
      const next = [];
      for (const name of names) {
        if (levels.has(name)) continue;
        levels.set(name, row);
        for (const edge of connections) {
          if (edge.from === name && !levels.has(edge.to)) next.push(edge.to);
        }
      }
      names = next;
      row += 1;
    }
  }

  place(components.filter(node => !incoming.has(node.name)).map(node => node.name));
  // A closed loop has no entry point. Start it at its first listed component.
  for (const node of components) {
    if (!levels.has(node.name)) place([node.name]);
  }

  const rows = Array.from({ length: Math.max(...levels.values()) + 1 }, () => []);
  for (const component of components) rows[levels.get(component.name)].push(component);
  const contentWidth = Math.max(...rows.map(row => row.length)) * (nodeWidth + columnGap) - columnGap;
  const feedback = connections.filter(edge => usesSideLane(levels.get(edge.from), levels.get(edge.to)));
  const nodes = rows.flatMap((row, y) => row.map((node, x) => ({
    ...node,
    x: inset + (contentWidth - (row.length * (nodeWidth + columnGap) - columnGap)) / 2 + x * (nodeWidth + columnGap),
    y: inset + y * (nodeHeight + rowGap),
  })));
  return {
    nodes,
    width: contentWidth + 2 * inset + (feedback.length ? feedbackLane + feedback.length * 10 : 0),
    height: rows.length * (nodeHeight + rowGap) - rowGap + 2 * inset,
    feedbackStart: inset + contentWidth + 27,
  };
}

function pointsFor(edge, nodes, feedbackStart, sideLaneIndex) {
  const from = nodes.get(edge.from);
  const to = nodes.get(edge.to);
  if (sideLaneIndex === null) {
    const start = [from.x + nodeWidth / 2, from.y + nodeHeight];
    const end = [to.x + nodeWidth / 2, to.y - 4];
    const bend = start[1] + rowGap * .57;
    return [start, [start[0], bend], [end[0], bend], end];
  }
  const start = [from.x + nodeWidth, from.y + nodeHeight * .67];
  const end = [to.x + nodeWidth + 4, to.y + nodeHeight * .33];
  const lane = feedbackStart + sideLaneIndex * 10;
  return [start, [lane, start[1]], [lane, end[1]], end];
}

function Connections({ model, showDescriptions = false }) {
  const { nodes, width, height, feedbackStart } = layout(model);
  const positions = new Map(nodes.map(node => [node.name, node]));
  let feedbackIndex = 0;

  return <figure className="architecture-map flowchart" aria-label="Project architecture flowchart">
    <figcaption>System connections</figcaption>
    <div className="flowchart-scroll" tabIndex={0} aria-label="Scrollable flowchart">
      <div className="flowchart-board" style={{ width, height }} role="list" aria-label="Project components">
        {model.connections.map((edge, index) => {
          const sideLane = usesSideLane(positions.get(edge.from).y, positions.get(edge.to).y, nodeHeight + rowGap);
          const points = pointsFor(edge, positions, feedbackStart, sideLane ? feedbackIndex++ : null);
          const [start, firstBend, secondBend, end] = points;
          const label = friendlyLinks.get(edge.label.toLowerCase()) || edge.label;
          const labelStyle = sideLane
            ? { left: firstBend[0] + 5, top: (start[1] + end[1]) / 2 }
            : { left: end[0], top: (secondBend[1] + end[1]) / 2 - 5 };
          return <div key={index} className="flowchart-edge" aria-hidden="true">
            {points.slice(1).map(([x, y], i) => {
              const [previousX, previousY] = points[i];
              if (x === previousX && y === previousY) return null;
              return <span key={i} className="flowchart-line" style={{
                left: Math.min(x, previousX), top: Math.min(y, previousY),
                width: Math.abs(x - previousX) || 2, height: Math.abs(y - previousY) || 2,
              }} />;
            })}
            <span className={'flowchart-arrow' + (sideLane ? ' points-left' : '')} style={{ left: end[0], top: end[1] }} />
            <span className={'flowchart-label' + (sideLane ? ' feedback-label' : '')}
              style={labelStyle} title={edge.label}>{label}</span>
          </div>;
        })}
        {nodes.map(node => {
          const friendlyName = friendlyNames.get(node.name.toLowerCase());
          return <div key={node.name} role="listitem" className="flowchart-node"
            style={{ left: node.x, top: node.y, width: nodeWidth, height: nodeHeight }} title={node.name}>
            <strong>{friendlyName || node.name}</strong>
            {friendlyName && <span>{node.name}</span>}
          </div>;
        })}
      </div>
    </div>
    <details className="flowchart-details" open={showDescriptions}>
      <summary>What each part does</summary>
      <dl>{model.components.map(node => <div key={node.name}><dt>{node.name}</dt><dd>{node.description}</dd></div>)}</dl>
    </details>
    {!!model.connections.length && <ul className="sr-only" aria-label="Flowchart connections">
      {model.connections.map(({ from, to, label }, index) => <li key={index}>{from} to {to}: {label}</li>)}
    </ul>}
  </figure>;
}

export default function ArchitectureFlow({ model }) {
  if (!model.journey) return <Connections model={model} showDescriptions />;

  return <figure className="architecture-map project-journey" aria-label="Project workflow">
    <figcaption>How it works</figcaption>
    {model.journey.summary && <p className="journey-summary">{model.journey.summary}</p>}
    <ol className="journey-steps" aria-label="Workflow steps">
      {model.journey.steps.map((step, index) => <li key={index}>
        <div className="journey-card">
          <h4>{step.title}</h4>
          <p>{step.description}</p>
          <span>{step.component}</span>
        </div>
        {index < model.journey.steps.length - 1 && <span className="journey-arrow" aria-hidden="true" />}
      </li>)}
    </ol>
    {model.components.length > 0 && <details className="journey-connections">
      <summary>See all system connections</summary>
      <Connections model={model} />
    </details>}
  </figure>;
}
