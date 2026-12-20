import type { ReactNode } from "react";
import { Fragment, createElement } from "react";

/**
 * The one copy renderer every page shares: it turns the approved copy's
 * [label](href) links into <a> and **bold** into <strong>, so frozen copy
 * renders as prose instead of printing its markup. Use it for any copied
 * string that may carry a link.
 */
export function renderCopy(text: string): ReactNode {
  if (!text) return text;
  const nodes: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined && match[2] !== undefined) {
      nodes.push(
        createElement(
          "a",
          { key: key++, href: match[2] },
          match[1],
        ),
      );
    } else if (match[3] !== undefined) {
      nodes.push(
        createElement("strong", { key: key++ }, match[3]),
      );
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return createElement(Fragment, null, ...nodes);
}

/**
 * The shared copy renderer under the name pages already call it as (the kit's
 * one-argument inline). The optional second argument is a key base for the
 * copied parts, so callers that pass one still type-check and keep stable keys.
 */
export function inline(text: string, keyBase?: string): ReactNode {
  void keyBase;
  return renderCopy(text);
}

/** Copy as paragraphs: a string is prose (a paragraph per blank-line block), anything else passes through. */
export function paragraphs(node: ReactNode): ReactNode {
  if (typeof node !== "string" && typeof node !== "number") return node;
  const blocks = String(node)
    .split(/\n{2,}/)
    .filter((text) => text.trim());
  if (!blocks.length) return null;
  return createElement(
    Fragment,
    null,
    ...blocks.map((text, index) =>
      createElement("p", { key: index }, renderCopy(text)),
    ),
  );
}
