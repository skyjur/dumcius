import { Fragment, useMemo, useState, type ReactNode } from 'react';

interface RichTextProps {
  html: string;
}

type TokenNode =
  | string
  | {
      tag: string;
      className?: 'r1' | 'r2';
      title?: string;
      children: TokenNode[];
    };

const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
const ATTR_RE = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
const ENTITY_RE = /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos|#39);/g;

function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(ENTITY_RE, (match, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
      case '#39':
        return "'";
      default: {
        const code = entity.startsWith('#x')
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
    }
  });
}

function getAttr(rawAttrs: string, name: string): string {
  if (!rawAttrs) return '';
  ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTR_RE.exec(rawAttrs)) !== null) {
    if (match[1].toLowerCase() === name) {
      return decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
    }
  }
  return '';
}

function parseRichText(html: string): TokenNode[] {
  const root: TokenNode[] = [];
  const stack: Array<{ tag: string; children: TokenNode[] }> = [
    { tag: '#root', children: root },
  ];

  let lastIndex = 0;
  TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TAG_RE.exec(html)) !== null) {
    if (match.index > lastIndex) {
      const text = decodeEntities(html.slice(lastIndex, match.index));
      if (text) stack[stack.length - 1].children.push(text);
    }

    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const rawAttrs = match[3] || '';
    const isSelfClosing = rawAttrs.trimEnd().endsWith('/');

    if (isClose) {
      let closeIdx = -1;
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) {
          closeIdx = i;
          break;
        }
      }
      if (closeIdx !== -1) {
        stack.length = closeIdx;
      }
    } else {
      const node: Extract<TokenNode, { tag: string }> = {
        tag,
        children: [],
      };
      if (tag === 'span') {
        const cls = getAttr(rawAttrs, 'class');
        if (cls === 'r1' || cls === 'r2') {
          node.className = cls;
        }
      } else if (tag === 'acronym' || tag === 'abbr') {
        node.title = getAttr(rawAttrs, 'title');
      }
      stack[stack.length - 1].children.push(node);
      if (!isSelfClosing) {
        stack.push(node);
      }
    }

    lastIndex = TAG_RE.lastIndex;
  }

  if (lastIndex < html.length) {
    const tail = decodeEntities(html.slice(lastIndex));
    if (tail) stack[stack.length - 1].children.push(tail);
  }

  return root;
}

function getTextContent(nodes: TokenNode[]): string {
  let out = '';
  for (const node of nodes) {
    out += typeof node === 'string' ? node : getTextContent(node.children);
  }
  return out;
}

export function Acronym({ text, title }: { text: string; title: string }) {
  const [open, setOpen] = useState(false);

  return (
    <span className="abbr-wrap">
      <abbr
        className="abbr-term"
        title={title}
        tabIndex={0}
        onClick={() => setOpen((prev) => !prev)}
        onBlur={() => setOpen(false)}
      >
        {text}
      </abbr>
      {open && title && <span className="abbr-popover">{title}</span>}
    </span>
  );
}

function renderNode(node: TokenNode, key: string): ReactNode {
  if (typeof node === 'string') {
    return node;
  }

  const { tag, children } = node;
  if (tag === 'acronym' || tag === 'abbr') {
    return <Acronym key={key} text={getTextContent(children)} title={node.title || ''} />;
  }

  const renderedChildren = children.map((child, idx) =>
    renderNode(child, `${key}-${idx}`),
  );

  if (tag === 'b' || tag === 'strong') {
    return <strong key={key}>{renderedChildren}</strong>;
  }
  if (tag === 'i' || tag === 'em') {
    return <em key={key}>{renderedChildren}</em>;
  }
  if (tag === 'span') {
    return (
      <span key={key} className={node.className}>
        {renderedChildren}
      </span>
    );
  }

  return <Fragment key={key}>{renderedChildren}</Fragment>;
}

export function RichText({ html }: RichTextProps) {
  const nodes = useMemo(() => (html ? parseRichText(html) : []), [html]);
  if (!html) return null;

  return <>{nodes.map((node, idx) => renderNode(node, `rt-${idx}`))}</>;
}
