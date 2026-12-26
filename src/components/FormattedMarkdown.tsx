function renderInlineTokens(line: string, depth = 0) {
  const tokens = line.split(/(\*\*[^*]+\*\*|``[^`]+``|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      const inner = token.slice(2, -2);
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {depth < 2 ? renderInlineTokens(inner, depth + 1) : inner}
        </strong>
      );
    }
    if (token.startsWith('``') && token.endsWith('``') && token.length > 4) {
      return (
        <code key={idx} className="font-mono text-xs bg-slate-100 text-slate-900 px-1.5 py-0.5 rounded">
          {token.slice(2, -2).trim()}
        </code>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code key={idx} className="font-mono text-xs bg-slate-100 text-slate-900 px-1.5 py-0.5 rounded">
          {token.slice(1, -1).trim()}
        </code>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      const inner = token.slice(1, -1);
      return (
        <em key={idx} className="italic text-slate-700">
          {depth < 2 ? renderInlineTokens(inner, depth + 1) : inner}
        </em>
      );
    }
    return <span key={idx}>{token}</span>;
  });
}

function parseTableRow(rowLine: string): string[] {
  const trimmed = rowLine.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(line.trim());
}

function isTableLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && (trimmed.startsWith('|') || trimmed.split('|').length >= 3);
}

export function FormattedMarkdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const nodes: Array<{
    type: 'blank' | 'hr' | 'heading' | 'bullet' | 'paragraph' | 'table' | 'code' | 'quote';
    key: number;
    content?: string;
    headers?: string[];
    rows?: string[][];
    quoteLines?: string[];
  }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    if (!line) {
      nodes.push({ type: 'blank', key: i });
      continue;
    }

    if (line.startsWith('```')) {
      const codeLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith('```')) {
        codeLines.push(lines[j]);
        j += 1;
      }
      nodes.push({ type: 'code', key: i, content: codeLines.join('\n') });
      i = j;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      let j = i;
      while (j < lines.length && /^>\s?/.test(lines[j].trim())) {
        quoteLines.push(lines[j].trim().replace(/^>\s?/, ''));
        j += 1;
      }
      nodes.push({ type: 'quote', key: i, quoteLines });
      i = j - 1;
      continue;
    }

    if (
      i + 1 < lines.length &&
      isTableLine(line) &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(line);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && isTableLine(lines[j]) && !isTableSeparator(lines[j])) {
        rows.push(parseTableRow(lines[j]));
        j += 1;
      }
      nodes.push({ type: 'table', key: i, headers, rows });
      i = j - 1;
      continue;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      nodes.push({ type: 'hr', key: i });
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      nodes.push({ type: 'heading', key: i, content: line.replace(/^#{1,4}\s+/, '') });
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      nodes.push({ type: 'bullet', key: i, content: line.replace(/^[-*•]\s+/, '') });
      continue;
    }
    nodes.push({ type: 'paragraph', key: i, content: line });
  }

  return (
    <div className="space-y-2 text-sm text-slate-800 leading-relaxed">
      {nodes.map((node) => {
        if (node.type === 'blank') {
          return <div key={node.key} className="h-1" aria-hidden="true" />;
        }
        if (node.type === 'hr') {
          return <hr key={node.key} className="border-slate-200 my-2" />;
        }
        if (node.type === 'code') {
          return (
            <pre
              key={node.key}
              className="bg-slate-50 border border-slate-200 text-slate-900 font-mono text-xs p-3.5 rounded-lg overflow-x-auto leading-relaxed my-2"
            >
              {node.content}
            </pre>
          );
        }
        if (node.type === 'quote') {
          return (
            <blockquote
              key={node.key}
              className="border-l-4 border-blue-600 bg-blue-50/70 px-3.5 py-2.5 rounded-r-lg text-slate-800 space-y-1 my-2"
            >
              {(node.quoteLines || []).map((qLine, qIdx) => (
                <p key={qIdx} className="text-sm leading-relaxed">
                  {renderInlineTokens(qLine)}
                </p>
              ))}
            </blockquote>
          );
        }
        if (node.type === 'heading') {
          return (
            <h4 key={node.key} className="text-sm font-semibold text-slate-950 pt-2 border-b border-slate-100 pb-1">
              {renderInlineTokens(node.content || '')}
            </h4>
          );
        }
        if (node.type === 'bullet') {
          return (
            <div key={node.key} className="flex items-start gap-2 pl-2">
              <span className="text-blue-700 mt-0.5 select-none" aria-hidden="true">
                •
              </span>
              <span>{renderInlineTokens(node.content || '')}</span>
            </div>
          );
        }
        if (node.type === 'table') {
          const headers = node.headers || [];
          const rows = node.rows || [];
          return (
            <div key={node.key} className="overflow-x-auto my-2 border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    {headers.map((header, hIdx) => (
                      <th key={hIdx} className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {renderInlineTokens(header)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50">
                      {headers.map((_, cIdx) => (
                        <td key={cIdx} className="px-3 py-2 text-slate-800">
                          {renderInlineTokens(row[cIdx] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <p key={node.key}>{renderInlineTokens(node.content || '')}</p>;
      })}
    </div>
  );
}
