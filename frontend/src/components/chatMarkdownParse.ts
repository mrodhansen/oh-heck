export type InlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'code'; text: string }
  | { type: 'gameLink'; label: string; href: string };

export type TableAlign = 'left' | 'center' | 'right';

export type ChatBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'code'; lang: string | null; code: string }
  | {
      type: 'table';
      headers: string[];
      aligns: TableAlign[];
      rows: string[][];
    }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'paragraph'; text: string };

const SAFE_GAME_PATH = /^\/games\/[A-Za-z0-9-]+$/;

function splitPipeRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableSeparator(line: string): TableAlign[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return null;
  const cells = splitPipeRow(trimmed);
  if (cells.length === 0) return null;
  const aligns: TableAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    if (cell.startsWith(':') && cell.endsWith(':')) aligns.push('center');
    else if (cell.endsWith(':')) aligns.push('right');
    else aligns.push('left');
  }
  return aligns;
}

function isHeadingLine(line: string): { level: 1 | 2 | 3; text: string } | null {
  const m = /^(#{1,3})\s+(.+)$/.exec(line.trim());
  if (!m?.[1] || !m[2]) return null;
  const level = m[1].length as 1 | 2 | 3;
  return { level, text: m[2].trim() };
}

function isUlLine(line: string): string | null {
  const m = /^\s*[-*]\s+(.+)$/.exec(line);
  return m?.[1]?.trim() ?? null;
}

function isOlLine(line: string): string | null {
  const m = /^\s*\d+\.\s+(.+)$/.exec(line);
  return m?.[1]?.trim() ?? null;
}

export function parseChatBlocks(markdown: string): ChatBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ChatBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim() || null;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++; // consume closing fence
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Heading
    const heading = isHeadingLine(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading.level, text: heading.text });
      i++;
      continue;
    }

    // GFM pipe table (header row + separator row)
    if (trimmed.includes('|') && i + 1 < lines.length) {
      const aligns = parseTableSeparator(lines[i + 1]!);
      if (aligns) {
        const headers = splitPipeRow(line);
        const colCount = headers.length;
        const normalizedAligns: TableAlign[] = Array.from(
          { length: colCount },
          (_, idx) => aligns[idx] ?? 'left',
        );
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length) {
          const rowLine = lines[i]!.trim();
          if (!rowLine || !rowLine.includes('|')) break;
          const cells = splitPipeRow(rowLine);
          rows.push(
            Array.from({ length: colCount }, (_, idx) => cells[idx] ?? ''),
          );
          i++;
        }
        blocks.push({
          type: 'table',
          headers,
          aligns: normalizedAligns,
          rows,
        });
        continue;
      }
    }

    // Unordered list
    const ulItem = isUlLine(line);
    if (ulItem !== null) {
      const items: string[] = [ulItem];
      i++;
      while (i < lines.length) {
        const nextItem = isUlLine(lines[i]!);
        if (nextItem === null) break;
        items.push(nextItem);
        i++;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    const olItem = isOlLine(line);
    if (olItem !== null) {
      const items: string[] = [olItem];
      i++;
      while (i < lines.length) {
        const nextItem = isOlLine(lines[i]!);
        if (nextItem === null) break;
        items.push(nextItem);
        i++;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph (join contiguous plain lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i]!;
      const nextTrimmed = next.trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('```') ||
        isHeadingLine(next) !== null ||
        isUlLine(next) !== null ||
        isOlLine(next) !== null ||
        (nextTrimmed.includes('|') &&
          i + 1 < lines.length &&
          parseTableSeparator(lines[i + 1]!) !== null)
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

const INLINE_PATTERN =
  /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      tokens.push({ type: 'text', text: text.slice(lastIndex, start) });
    }

    const codeText = match[1];
    const boldText = match[2];
    const linkLabel = match[3];
    const linkHref = match[4];

    if (codeText !== undefined) {
      tokens.push({ type: 'code', text: codeText });
    } else if (boldText !== undefined) {
      tokens.push({ type: 'bold', text: boldText });
    } else if (linkLabel !== undefined && linkHref !== undefined) {
      if (SAFE_GAME_PATH.test(linkHref)) {
        tokens.push({ type: 'gameLink', label: linkLabel, href: linkHref });
      } else {
        // Non-game or unsafe URLs stay plain text — never render arbitrary hrefs.
        tokens.push({ type: 'text', text: linkLabel });
      }
    }

    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return tokens;
}
