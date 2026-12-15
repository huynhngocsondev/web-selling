import { invalidCatalogInput } from './errors.js';

export type InlineDescriptionNode =
  { type: 'text'; text: string; marks?: Array<{ type: 'bold' | 'italic' }> } | { type: 'hardBreak' };
export type DescriptionNode =
  | { type: 'paragraph'; content?: InlineDescriptionNode[] }
  | { type: 'heading'; attrs: { level: 2 | 3 }; content?: InlineDescriptionNode[] }
  | {
      type: 'bulletList' | 'orderedList';
      content: Array<{
        type: 'listItem';
        content: Array<{ type: 'paragraph'; content?: InlineDescriptionNode[] }>;
      }>;
    }
  | { type: 'image'; attrs: { src: string; alt: string } };
export interface ProductDescriptionDocument {
  type: 'doc';
  content: DescriptionNode[];
}

const imagePattern = /^\/api\/catalog\/images\/[a-f\d]{24}$/i;
const invalid = () => invalidCatalogInput('Nội dung mô tả không hợp lệ.');
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
};

export function parseProductDescription(value: unknown): ProductDescriptionDocument | null {
  if (value === null || value === undefined) return null;
  if (JSON.stringify(value).length > 40_000) throw invalid();
  const document = record(value);
  if (document.type !== 'doc' || !Array.isArray(document.content) || document.content.length > 120)
    throw invalid();
  let textLength = 0;
  let images = 0;
  let nodes = 0;
  const count = () => {
    if (++nodes > 250) throw invalid();
  };
  const inline = (input: unknown): InlineDescriptionNode[] | undefined => {
    if (input === undefined) return undefined;
    if (!Array.isArray(input) || input.length > 120) throw invalid();
    return input.map((item) => {
      count();
      const node = record(item);
      if (node.type === 'hardBreak') return { type: 'hardBreak' };
      if (node.type !== 'text' || typeof node.text !== 'string' || !node.text) throw invalid();
      textLength += node.text.length;
      if (textLength > 10_000) throw invalidCatalogInput('Mô tả tối đa 10.000 ký tự.');
      let marks: Array<{ type: 'bold' | 'italic' }> | undefined;
      if (node.marks !== undefined) {
        if (!Array.isArray(node.marks) || node.marks.length > 2) throw invalid();
        marks = node.marks.map((mark) => {
          const type = record(mark).type;
          if (type !== 'bold' && type !== 'italic') throw invalid();
          return { type };
        });
        if (new Set(marks.map((mark) => mark.type)).size !== marks.length) throw invalid();
      }
      return { type: 'text', text: node.text, ...(marks?.length ? { marks } : {}) };
    });
  };
  const paragraph = (input: unknown): { type: 'paragraph'; content?: InlineDescriptionNode[] } => {
    count();
    const node = record(input);
    if (node.type !== 'paragraph') throw invalid();
    const content = inline(node.content);
    return { type: 'paragraph', ...(content?.length ? { content } : {}) };
  };
  const content: DescriptionNode[] = document.content.map((item) => {
    count();
    const node = record(item);
    if (node.type === 'paragraph') return paragraph(item);
    if (node.type === 'heading') {
      const level = record(node.attrs).level;
      if (level !== 2 && level !== 3) throw invalid();
      const children = inline(node.content);
      return { type: 'heading', attrs: { level }, ...(children?.length ? { content: children } : {}) };
    }
    if (node.type === 'image') {
      const attrs = record(node.attrs);
      if (
        typeof attrs.src !== 'string' ||
        !imagePattern.test(attrs.src) ||
        typeof attrs.alt !== 'string' ||
        !attrs.alt.trim() ||
        attrs.alt.length > 300 ||
        ++images > 10
      )
        throw invalid();
      return { type: 'image', attrs: { src: attrs.src.toLowerCase(), alt: attrs.alt.trim() } };
    }
    if (node.type === 'bulletList' || node.type === 'orderedList') {
      if (!Array.isArray(node.content) || !node.content.length || node.content.length > 40) throw invalid();
      const items = node.content.map((entry) => {
        count();
        const listItem = record(entry);
        if (
          listItem.type !== 'listItem' ||
          !Array.isArray(listItem.content) ||
          !listItem.content.length ||
          listItem.content.length > 10
        )
          throw invalid();
        return { type: 'listItem' as const, content: listItem.content.map(paragraph) };
      });
      return { type: node.type, content: items };
    }
    throw invalid();
  });
  return { type: 'doc', content };
}

export function descriptionImageUrls(document: ProductDescriptionDocument | null): string[] {
  return document?.content.flatMap((node) => (node.type === 'image' ? [node.attrs.src] : [])) ?? [];
}

export function descriptionPlainText(document: ProductDescriptionDocument): string {
  const text = (nodes?: InlineDescriptionNode[]) =>
    nodes?.map((node) => (node.type === 'text' ? node.text : '\n')).join('') ?? '';
  return document.content
    .map((node) => {
      if (node.type === 'image') return '';
      if (node.type === 'bulletList' || node.type === 'orderedList')
        return node.content.map((item) => item.content.map((p) => text(p.content)).join('\n')).join('\n');
      if (node.type === 'paragraph' || node.type === 'heading') return text(node.content);
      return '';
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}
