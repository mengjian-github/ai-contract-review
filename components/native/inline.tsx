import type { ReactNode } from "react";

/** Render the copy's markdown-style [label](href) links without an md library. */
export default function inline(text: string, keyBase?: string): ReactNode {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, i) => {
    const match = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!match) return <span key={`${keyBase ?? "p"}-${i}`}>{part}</span>;
    return (
      <a key={`${keyBase ?? "p"}-${i}`} href={match[2]}>
        {match[1]}
      </a>
    );
  });
}
