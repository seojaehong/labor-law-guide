import type { ReactNode } from "react";

// 판결문 글자에서 「이유」(위 요지가 옮겨 온 글자)가 시작하는 곳부터를 접어 둔다.
// 글자는 그대로 두고 화면 중복만 줄인다 — 접힌 글자도 HTML 에 그대로 있고 내보내기·인용에도 그대로 들어간다.
// 펼치기 문구(summary)는 data-export-skip 이라 내보내기 글자에 섞이지 않는다.

export type ReasonFold = { reason: string; label: string };

/** reason 이 text 안에 그대로 있으면 [앞, 이유부터 끝] — 없으면 null */
export function splitAtReason(text: string, reason: string): [string, string] | null {
  if (reason.trim().length < 50) return null;
  const at = text.indexOf(reason);
  return at === -1 ? null : [text.slice(0, at), text.slice(at)];
}

export default function ReasonFoldText({
  text,
  fold,
  exportProps,
  className,
}: {
  text: string;
  fold?: ReasonFold | null;
  exportProps: Record<string, string>;
  className: string;
}): ReactNode {
  const split = fold ? splitAtReason(text, fold.reason) : null;
  if (!fold || !split) return <p {...exportProps} className={className}>{text}</p>;
  const [before, rest] = split;
  return (
    <div {...exportProps} className={className}>
      {before.trim() ? before : null}
      <details className="mt-2 rounded-lg border bg-muted/20 px-3 py-2">
        <summary data-export-skip="" className="cursor-pointer whitespace-normal text-sm font-medium text-muted-foreground">
          {fold.label}
        </summary>
        <div className="mt-3">{rest}</div>
      </details>
    </div>
  );
}
