import type { ReactNode } from "react";

function renderInlineSpans(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-bold">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[12px] text-[#142B55]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function CopilotMarkdown({
  content,
  className = "text-[#17243A]",
}: {
  content: string;
  className?: string;
}) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let listItems: { ordered: boolean; items: string[] } | null = null;
  let paraLines: string[] = [];

  const flushPara = () => {
    if (paraLines.length === 0) return;
    const joined = paraLines.join(" ").trim();
    if (joined) {
      blocks.push(
        <p key={`p-${blocks.length}`} className={`text-sm leading-relaxed ${className}`}>
          {renderInlineSpans(joined)}
        </p>,
      );
    }
    paraLines = [];
  };

  const flushList = () => {
    if (!listItems || listItems.items.length === 0) return;
    const Tag = listItems.ordered ? "ol" : "ul";
    blocks.push(
      <Tag
        key={`l-${blocks.length}`}
        className={`${
          listItems.ordered ? "list-decimal" : "list-disc"
        } space-y-1 pl-5 text-sm leading-relaxed ${className}`}
      >
        {listItems.items.map((item, idx) => (
          <li key={idx}>{renderInlineSpans(item)}</li>
        ))}
      </Tag>,
    );
    listItems = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
    const orderedMatch = trimmed.match(/^\d+\.\s+(.*)$/);

    if (bulletMatch) {
      flushPara();
      if (!listItems || listItems.ordered) {
        flushList();
        listItems = { ordered: false, items: [] };
      }
      listItems.items.push(bulletMatch[1] ?? "");
      continue;
    }

    if (orderedMatch) {
      flushPara();
      if (!listItems || !listItems.ordered) {
        flushList();
        listItems = { ordered: true, items: [] };
      }
      listItems.items.push(orderedMatch[1] ?? "");
      continue;
    }

    flushList();
    paraLines.push(trimmed);
  }

  flushPara();
  flushList();

  return <div className="space-y-2">{blocks}</div>;
}
