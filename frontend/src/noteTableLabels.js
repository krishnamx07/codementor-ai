/** Repeat GFM column names in narrow Studio notes while keeping table headers. */
export default function noteTableLabels() {
  function text(node) {
    return node.value ?? node.properties?.alt ?? node.children?.map(text).join('') ?? '';
  }

  function visit(node) {
    if (node.tagName !== 'table') {
      node.children?.forEach(visit);
      return;
    }
    const head = node.children.find(child => child.tagName === 'thead');
    const row = head?.children.find(child => child.tagName === 'tr');
    const headers = row?.children.filter(child => child.tagName === 'th') ?? [];
    const labels = headers.map(header => text(header).trim());
    const body = node.children.find(child => child.tagName === 'tbody');
    for (const tr of body?.children ?? []) {
      if (tr.tagName !== 'tr') continue;
      tr.children.filter(child => child.tagName === 'td').forEach((cell, index) => {
        cell.children.unshift({
          type: 'element',
          tagName: 'span',
          properties: { className: ['note-field'], ariaHidden: 'true' },
          children: [{ type: 'text', value: labels[index] || 'Column ' + (index + 1) }],
        });
      });
    }
  }
  return visit;
}
