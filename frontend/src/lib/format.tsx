import React from "react";

/**
 * Renders inline markdown (**bold**, *italic*, `code`) safely as React nodes
 * while preserving line breaks.
 */
function formatInline(line: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  const parts = line.split(tokenRegex);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={key} className="font-bold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={key} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={key} className="bg-black/10 px-1 py-0.5 font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

export function renderFormattedMessage(text: string): React.ReactNode {
  if (!text) return null;
  const lines = text.split(/\r?\n/);
  return lines.map((line, i) => (
    <React.Fragment key={i}>
      {formatInline(line, `line-${i}`)}
      {i < lines.length - 1 ? <br /> : null}
    </React.Fragment>
  ));
}
