import type { MarkdownDocument } from '../types';
import { JSONContent } from '@tiptap/core';

export interface ExportResult {
  success: boolean;
  canceled?: boolean;
  filePath?: string;
  error?: string;
  skippedImages?: number;
}

interface MarkdownImage {
  token: string;
  source: string;
  alt: string;
  fallback: string;
}

type ImageRenderer = (node: JSONContent) => string;

declare global {
  interface Window {
    electronAPI?: {
      openMarkdown: () => Promise<void>;
      onMarkdownOpened: (callback: (doc: MarkdownDocument) => void) => () => void;
      refreshMarkdown: (id: string) => Promise<string>;
      closeMarkdown: (id: string) => void;
      markdownImage: (id: string, reference: string) => Promise<string | null>;
      platform: string;
      toggleMaximize: () => void;
      exportMarkdown?: (payload: { title: string; content: string; images: MarkdownImage[] }) => Promise<ExportResult>;
      exportPdf?: (payload: { title: string }) => Promise<ExportResult>;
    };
  }
}

/**
 * Render inline marks (bold, italic, strike, code, link) on a text node
 */
function renderTextWithMarks(node: JSONContent): string {
  const text = node.text || '';
  if (!text) return '';
  const marks = node.marks || [];
  if (marks.length === 0) return text;

  // Apply code mark first so other marks wrap outside backticks
  const sortedMarks = [...marks].sort((a, b) => {
    if (a.type === 'code') return -1;
    if (b.type === 'code') return 1;
    return 0;
  });

  let result = text;
  for (const mark of sortedMarks) {
    switch (mark.type) {
      case 'code': {
        const backticks = result.includes('`') ? '``' : '`';
        const pad = result.startsWith('`') || result.endsWith('`') ? ' ' : '';
        result = `${backticks}${pad}${result}${pad}${backticks}`;
        break;
      }
      case 'bold':
        result = `**${result}**`;
        break;
      case 'italic':
        result = `*${result}*`;
        break;
      case 'strike':
        result = `~~${result}~~`;
        break;
      case 'link': {
        const href = mark.attrs?.href || '';
        result = href ? `[${result}](${href})` : result;
        break;
      }
      default:
        break;
    }
  }
  return result;
}

/**
 * Render inline children of a paragraph, heading, or table cell
 */
function renderInline(nodes: JSONContent[] | undefined, renderImage: ImageRenderer): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes
    .map((child) => {
      switch (child.type) {
        case 'text':
          return renderTextWithMarks(child);
        case 'hardBreak':
          return '\n';
        case 'mathInline': {
          const latex = (child.attrs?.latex || '').trim();
          return latex ? `$${latex}$` : '';
        }
        case 'image':
          return renderImage(child);
        default:
          return renderInline(child.content, renderImage);
      }
    })
    .join('');
}

/**
 * Render image node cleanly for AI consumption:
 * Strip huge base64 data URIs so they never blow up AI context/token windows.
 */
function renderImageForClipboard(node: JSONContent): string {
  const src: string = node.attrs?.src || '';
  const alt: string = (node.attrs?.alt || '').trim();
  if (!src || /^data:/i.test(src)) {
    return alt ? `[图片: ${alt}]` : '[图片]';
  }
  return `![${alt || '图片'}](${src})`;
}

/**
 * Render a TipTap table node to standard GFM Markdown table
 */
function renderTable(node: JSONContent, renderImage: ImageRenderer): string {
  const rows = node.content || [];
  if (rows.length === 0) return '';

  const matrix: string[][] = rows.map((row) =>
    (row.content || []).map((cell) => {
      const cellText = (cell.content || [])
        .map((block) => block.type === 'image' ? renderImage(block) : renderInline(block.content, renderImage))
        .join(' ')
        .replace(/\n+/g, '<br>')
        .replace(/\|/g, '\\|')
        .trim();
      return cellText;
    })
  );

  const colCount = Math.max(...matrix.map((r) => r.length), 1);
  const normalizeRow = (r: string[]) => {
    const padded = [...r];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  };

  const lines: string[] = [];
  lines.push(normalizeRow(matrix[0]));
  lines.push(`| ${Array(colCount).fill('---').join(' | ')} |`);
  for (let i = 1; i < matrix.length; i++) {
    lines.push(normalizeRow(matrix[i]));
  }
  return lines.join('\n');
}

/**
 * Render bulletList or orderedList (supports nested lists)
 */
function renderList(node: JSONContent, ordered: boolean, renderImage: ImageRenderer, depth: number): string {
  const items = node.content || [];
  const startNum = Number(node.attrs?.start ?? node.attrs?.order ?? 1) || 1;
  const indent = '  '.repeat(depth);

  return items
    .map((item, idx) => {
      const marker = ordered ? `${startNum + idx}. ` : '- ';
      const children = item.content || [];
      if (children.length === 0) return `${indent}${marker}`;

      const parts: string[] = [];
      children.forEach((child, cIdx) => {
        if (child.type === 'paragraph') {
          const text = renderInline(child.content, renderImage);
          if (cIdx === 0) {
            parts.push(`${indent}${marker}${text}`);
          } else {
            parts.push(`${indent}  ${text}`);
          }
        } else if (child.type === 'bulletList') {
          parts.push(renderList(child, false, renderImage, depth + 1));
        } else if (child.type === 'orderedList') {
          parts.push(renderList(child, true, renderImage, depth + 1));
        } else {
          const blockMd = renderBlock(child, renderImage, depth + 1);
          if (blockMd) {
            const prefix = cIdx === 0 ? `${indent}${marker}` : `${indent}  `;
            parts.push(`${prefix}${blockMd}`);
          }
        }
      });

      return parts.join('\n');
    })
    .join('\n');
}

/**
 * Render a single block-level TipTap node to Markdown
 */
function renderBlock(node: JSONContent, renderImage: ImageRenderer, depth = 0): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1));
      const text = renderInline(node.content, renderImage).trim();
      return `${'#'.repeat(level)} ${text}`;
    }

    case 'paragraph': {
      return renderInline(node.content, renderImage);
    }

    case 'codeBlock': {
      const lang = (node.attrs?.language || '').trim();
      const code = (node.content || []).map((c) => c.text || '').join('');
      const fence = code.includes('```') ? '````' : '```';
      return `${fence}${lang}\n${code}\n${fence}`;
    }

    case 'blockquote': {
      const inner = (node.content || [])
        .map((child) => renderBlock(child, renderImage, depth))
        .filter((s) => s !== '')
        .join('\n\n');
      if (!inner) return '';
      return inner
        .split('\n')
        .map((line) => (line.trim() === '' ? '>' : `> ${line}`))
        .join('\n');
    }

    case 'bulletList':
      return renderList(node, false, renderImage, depth);

    case 'orderedList':
      return renderList(node, true, renderImage, depth);

    case 'horizontalRule':
      return '---';

    case 'table':
      return renderTable(node, renderImage);

    case 'mathBlock': {
      const latex = (node.attrs?.latex || '').trim();
      return latex ? `$$\n${latex}\n$$` : '';
    }

    case 'image':
      return renderImage(node);

    default: {
      if (node.content) {
        return node.content.map((c) => renderBlock(c, renderImage, depth)).join('\n\n');
      }
      return '';
    }
  }
}

/**
 * Convert TipTap JSON document into clean, AI-friendly Markdown.
 */
export function tiptapJsonToMarkdown(
  doc: JSONContent,
  notebookTitle?: string,
  renderImage: ImageRenderer = renderImageForClipboard,
): string {
  const blocks = doc.content || [];
  const renderedBlocks = blocks
    .map((block) => renderBlock(block, renderImage))
    .filter((b, idx, arr) => {
      // Collapse consecutive empty lines
      if (b.trim() === '' && (idx === 0 || arr[idx - 1].trim() === '')) {
        return false;
      }
      return true;
    });

  let body = renderedBlocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();

  // Prepend notebook title as H1 if document does not already begin with an H1
  const firstBlock = blocks[0];
  const startsWithH1 = firstBlock?.type === 'heading' && firstBlock.attrs?.level === 1;
  if (notebookTitle && !startsWithH1) {
    body = body ? `# ${notebookTitle}\n\n${body}` : `# ${notebookTitle}`;
  }

  return body + '\n';
}

export function sanitizeFileName(name: string): string {
  return (name || 'QNote-笔记').replace(/[\\/:*?"<>|]/g, '_').trim() || 'QNote-笔记';
}

/**
 * Export Markdown file via Electron native dialog, or browser Blob download fallback
 */
export async function exportMarkdownFile(title: string, doc: JSONContent): Promise<ExportResult> {
  try {
    if (window.electronAPI?.exportMarkdown) {
      const images: MarkdownImage[] = [];
      const content = tiptapJsonToMarkdown(doc, title, (node) => {
        const source: string = node.attrs?.src || '';
        const fallback = renderImageForClipboard(node);
        if (!/^(data:image\/|https?:\/\/)/i.test(source)) return fallback;

        const token = `@@QN_IMAGE_${crypto.randomUUID()}@@`;
        const alt = String(node.attrs?.alt || '图片').replace(/\s+/g, ' ').trim() || '图片';
        images.push({ token, source, alt, fallback });
        return token;
      });
      return await window.electronAPI.exportMarkdown({ title, content, images });
    }

    // Browser fallback
    const markdown = tiptapJsonToMarkdown(doc, title);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFileName(title)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || '导出失败' };
  }
}

/**
 * Export PDF file via Electron printToPDF, or browser print dialog fallback
 */
export async function exportPdfFile(title: string): Promise<ExportResult> {
  if (window.electronAPI?.exportPdf) {
    return window.electronAPI.exportPdf({ title });
  }

  // Browser fallback
  window.print();
  return { success: true };
}
