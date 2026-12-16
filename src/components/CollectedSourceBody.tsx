import collectedSourceAnchors, { COLLECTED_ANCHOR_PREFIX } from "@/lib/collected-source-anchors";
import type { Root, RootContent } from 'mdast';
import { isValidElement, type ReactNode } from 'react';
import ReactMarkdown, { type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import type { VFile } from 'vfile';
import SourceMarkdownLink from './SourceMarkdownLink';

// Markdown keeps only the list start. Recover each marker before conversion to HTML.
function preserveListNumbers() {
  return (tree: Root, file: VFile) => {
    // Parser offsets skip a leading BOM, so drop it here too.
    const source = file.toString().replace(/^﻿/u, '');
    function walk(node: Root | RootContent): void {
      if (node.type === 'list' && node.ordered) {
        let next = node.start ?? 1;
        const values = node.children.map((item) => {
          const offset = item.position?.start.offset;
          // CommonMark markers have at most nine digits and a delimiter.
          const marker = offset == null ? null : /^(\d+)[.)]/u.exec(source.slice(offset, offset + 10));
          const value = marker ? Number(marker[1]) : next;
          next = value + 1;
          return value;
        });
        // Number every item once any differs: raw HTML items can shift later automatic numbers.
        const start = node.start ?? 1;
        if (values.some((value, i) => value !== start + i)) {
          node.children.forEach((item, i) => {
            const data = item.data ??= {};
            data.hProperties = { ...data.hProperties, value: values[i] };
          });
        }
      }
      if ('children' in node) node.children.forEach(walk);
    }
    walk(tree);
  };
}

// Source text (law.go.kr originals) uses line breaks as structure: show each break as-is.
function sourceLineBreaks() {
  return (tree: Root) => {
    function walk(node: Root | RootContent): void {
      if (!('children' in node)) return;
      const out: RootContent[] = [];
      for (const child of node.children as RootContent[]) {
        if (child.type === 'text' && child.value.includes('\n')) {
          child.value.split('\n').forEach((part, i) => {
            if (i > 0) out.push({ type: 'break' });
            if (part) out.push({ type: 'text', value: part });
          });
        } else {
          walk(child);
          out.push(child);
        }
      }
      (node as { children: RootContent[] }).children = out;
    }
    walk(tree);
  };
}

// Raw HTML, pipe tables and fences change block parsing: keep the plain Markdown path for them.
export function canUseSourceLines(text: string): boolean {
  return !/<[a-zA-Z/!]|^\s*\||^\s*(```|~~~)/mu.test(text);
}

// The default handler adds a "\n" text after <br>; copy/export already turn <br> into a newline.
const breakOnly = { handlers: { break: () => ({ type: 'element' as const, tagName: 'br', properties: {}, children: [] }) } };

// In source text, a leading "* " is a note mark and "-----" is a divider, not Markdown.
export function escapeSourceLines(text: string): string {
  return text.replace(/^([*+]) /gmu, '\\$1 ').replace(/^([-=_*])(\1{2,}\s*)$/gmu, '\\$1$2');
}

const schema={tagNames:['p','br','div','span','strong','em','b','i','ul','ol','li','table','thead','tbody','tfoot','tr','td','th','blockquote','pre','code','h1','h2','h3','h4','a','hr'],clobber:['id','name'],clobberPrefix:COLLECTED_ANCHOR_PREFIX,attributes:{'*':['id','name'],a:['href','dataFootnoteRef','dataFootnoteBackref','ariaDescribedBy','ariaLabel'],ol:['start','reversed','type'],li:['value'],td:['colSpan','rowSpan'],th:['colSpan','rowSpan']},protocols:{href:['http','https']},strip:['script','style','iframe','object','embed','img','svg','math','input','form']};
function sourceOptions(anchorScope?: string, sourceLines?: boolean): Options {
 const prefix=anchorScope&&/^[a-z0-9-]+$/.test(anchorScope)?COLLECTED_ANCHOR_PREFIX+anchorScope+'-':COLLECTED_ANCHOR_PREFIX;
 const scopedSchema={...schema,clobberPrefix:prefix};
 if (sourceLines) return { remarkPlugins: [remarkGfm, preserveListNumbers, sourceLineBreaks], remarkRehypeOptions: breakOnly, rehypePlugins: [rehypeRaw, [rehypeSanitize, scopedSchema], [collectedSourceAnchors, {prefix}]] };
 return { remarkPlugins: [remarkGfm, preserveListNumbers], rehypePlugins: [rehypeRaw, [rehypeSanitize, scopedSchema], [collectedSourceAnchors, {prefix}]] };
}

// Compare sanitized Markdown text, including the label added to unverified links.
export function collectedSourceText(text: string): string {
  function read(node: ReactNode): string {
    if (typeof node === 'string') return node;
    if (Array.isArray(node)) return node.map(read).join(' ');
    if (!isValidElement<{ children?: ReactNode; href?: string }>(node)) return '';
    if (node.type === 'a') return read(SourceMarkdownLink(node.props));
    return read(node.props.children);
  }
  return text ? read(ReactMarkdown({ ...sourceOptions(), children: text })).replace(/\s+/gu, ' ').trim() : '';
}

/** Parse stored HTML as data, sanitize, then render an allowlisted tree. No raw DOM insertion. */
export default function CollectedSourceBody({text,anchorScope,sourceLines:wantLines}:{text:string;anchorScope?:string;sourceLines?:boolean}) {
 const sourceLines = Boolean(wantLines) && canUseSourceLines(text);
 return <div className="reading-prose break-words [&_p]:mb-4 [&_li]:ml-4 [&_ul>li]:list-disc"><ReactMarkdown {...sourceOptions(anchorScope, sourceLines)} components={{ol:({children,start,reversed,type})=><ol start={start} reversed={reversed} type={type} style={{listStyleType:type==='a'?'lower-alpha':type==='A'?'upper-alpha':type==='i'?'lower-roman':type==='I'?'upper-roman':'decimal'}}>{children}</ol>,a:props=><SourceMarkdownLink {...props}/>,table:({children})=><div className="reading-table-scroll" role="region" aria-label="수집 본문 표" tabIndex={0}><table>{children}</table></div>}}>{sourceLines ? escapeSourceLines(text) : text}</ReactMarkdown></div>;
}
