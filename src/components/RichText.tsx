import { Fragment, useState, type ReactNode } from 'react';

interface RichTextProps {
  html: string;
}

function Acronym({ text, title }: { text: string; title: string }) {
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

function renderNode(node: ChildNode, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const children = Array.from(el.childNodes).map((child, idx) =>
    renderNode(child, `${key}-${idx}`),
  );

  if (tag === 'b' || tag === 'strong') {
    return <strong key={key}>{children}</strong>;
  }
  if (tag === 'i' || tag === 'em') {
    return <em key={key}>{children}</em>;
  }
  if (tag === 'span') {
    const cls = el.getAttribute('class');
    const safeClass = cls === 'r1' || cls === 'r2' ? cls : undefined;
    return (
      <span key={key} className={safeClass}>
        {children}
      </span>
    );
  }
  if (tag === 'acronym' || tag === 'abbr') {
    const title = el.getAttribute('title') || '';
    const text = el.textContent || '';
    return <Acronym key={key} text={text} title={title} />;
  }

  return <Fragment key={key}>{children}</Fragment>;
}

export function RichText({ html }: RichTextProps) {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return <>{html}</>;

  return (
    <>
      {Array.from(root.childNodes).map((child, idx) =>
        renderNode(child, `rt-${idx}`),
      )}
    </>
  );
}
