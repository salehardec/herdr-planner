/* The agent's closing note is Markdown. A small renderer for the blocks it actually uses (headings, lists,
   quotes, fences, rules, paragraphs) and for inline code, emphasis and http(s) links. Everything becomes
   Preact nodes, so the text of an agent is never read as markup. */
import type { JSX } from 'preact';

type Heading = 1 | 2 | 3 | 4 | 5 | 6;
export type MdBlock =
  | { kind: 'h'; level: Heading; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'hr' };

const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const ORDERED = /^\s{0,3}\d+[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;

const startsBlock = (line: string): boolean =>
  HEADING.test(line) || BULLET.test(line) || ORDERED.test(line) || QUOTE.test(line) || FENCE.test(line) || HR.test(line);

export function parseMarkdown(text: string): MdBlock[] {
  const lines = (text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1][0];
      const close = new RegExp('^\\s{0,3}' + (mark === '`' ? '`' : '~') + '{3,}\\s*$');
      const body: string[] = [];
      i++;
      while (i < lines.length && !close.test(lines[i])) { body.push(lines[i]); i++; }
      if (i < lines.length) i++;
      out.push({ kind: 'code', text: body.join('\n') });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      out.push({ kind: 'h', level: Math.min(6, h[1].length) as Heading, text: h[2] });
      i++;
      continue;
    }
    if (HR.test(line)) { out.push({ kind: 'hr' }); i++; continue; }
    if (BULLET.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = BULLET.exec(lines[i]);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      out.push({ kind: 'ul', items });
      continue;
    }
    if (ORDERED.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = ORDERED.exec(lines[i]);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      out.push({ kind: 'ol', items });
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length) {
        const m = QUOTE.exec(lines[i]);
        if (!m) break;
        quoted.push(m[1]);
        i++;
      }
      out.push({ kind: 'quote', lines: quoted });
      continue;
    }
    const para = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) { para.push(lines[i].trim()); i++; }
    out.push({ kind: 'p', text: para.join(' ') });
  }
  return out;
}

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;

/** Inline code, **bold**, *italic* and http(s) links; all other text stays text. */
export function MdInline(props: { text: string }): JSX.Element {
  const text = props.text;
  const parts: (string | JSX.Element)[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    const tok = m[1];
    if (tok.startsWith('`')) {
      parts.push(<code key={at}>{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith('**')) {
      parts.push(<strong key={at}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('*')) {
      parts.push(<em key={at}>{tok.slice(1, -1)}</em>);
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      parts.push(link
        ? <a key={at} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>
        : tok);
    }
    last = at + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

export function Markdown(props: { text: string }): JSX.Element {
  const blocks = parseMarkdown(props.text);
  return (
    <div class="md">
      {blocks.map((b, i) => {
        switch (b.kind) {
          case 'h': {
            const Tag = b.level === 1 ? 'h3' : b.level === 2 ? 'h4' : 'h5';
            return <Tag key={i}><MdInline text={b.text} /></Tag>;
          }
          case 'ul':
            return <ul key={i}>{b.items.map((it, j) => <li key={j}><MdInline text={it} /></li>)}</ul>;
          case 'ol':
            return <ol key={i}>{b.items.map((it, j) => <li key={j}><MdInline text={it} /></li>)}</ol>;
          case 'code':
            return <pre key={i}><code>{b.text}</code></pre>;
          case 'quote':
            return <blockquote key={i}>{b.lines.map((l, j) => <p key={j}><MdInline text={l} /></p>)}</blockquote>;
          case 'hr':
            return <hr key={i} />;
          default:
            return <p key={i}><MdInline text={b.text} /></p>;
        }
      })}
    </div>
  );
}
