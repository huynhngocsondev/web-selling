export type DescriptionInline =
  { type: 'text'; text: string; marks?: Array<{ type: 'bold' | 'italic' }> } | { type: 'hardBreak' };
export type DescriptionNode =
  | { type: 'paragraph'; content?: DescriptionInline[] }
  | { type: 'heading'; attrs: { level: 2 | 3 }; content?: DescriptionInline[] }
  | {
      type: 'bulletList' | 'orderedList';
      content: Array<{
        type: 'listItem';
        content: Array<{ type: 'paragraph'; content?: DescriptionInline[] }>;
      }>;
    }
  | { type: 'image'; attrs: { src: string; alt: string } };
export interface DescriptionDocument {
  type: 'doc';
  content: DescriptionNode[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function isDescriptionDocument(value: unknown): value is DescriptionDocument {
  if (
    !isRecord(value) ||
    value.type !== 'doc' ||
    !Array.isArray(value.content) ||
    value.content.length > 120 ||
    JSON.stringify(value).length > 40_000
  )
    return false;
  let nodes = 0;
  let images = 0;
  let textLength = 0;
  const inline = (items: unknown): boolean =>
    items === undefined ||
    (Array.isArray(items) &&
      items.length <= 120 &&
      items.every((item) => {
        if (++nodes > 250 || !isRecord(item)) return false;
        if (item.type === 'hardBreak') return true;
        if (item.type !== 'text' || typeof item.text !== 'string' || !item.text) return false;
        textLength += item.text.length;
        return (
          textLength <= 10_000 &&
          (item.marks === undefined ||
            (Array.isArray(item.marks) &&
              item.marks.length <= 2 &&
              item.marks.every((mark) => isRecord(mark) && (mark.type === 'bold' || mark.type === 'italic'))))
        );
      }));
  const paragraph = (item: unknown): boolean =>
    isRecord(item) && item.type === 'paragraph' && inline(item.content);
  return value.content.every((item) => {
    if (++nodes > 250 || !isRecord(item)) return false;
    if (item.type === 'paragraph') return paragraph(item);
    if (item.type === 'heading')
      return (
        isRecord(item.attrs) && (item.attrs.level === 2 || item.attrs.level === 3) && inline(item.content)
      );
    if (item.type === 'image')
      return (
        ++images <= 10 &&
        isRecord(item.attrs) &&
        typeof item.attrs.src === 'string' &&
        /^\/api\/catalog\/images\/[a-f\d]{24}$/i.test(item.attrs.src) &&
        typeof item.attrs.alt === 'string' &&
        item.attrs.alt.trim().length > 0 &&
        item.attrs.alt.length <= 300
      );
    if (item.type === 'bulletList' || item.type === 'orderedList')
      return (
        Array.isArray(item.content) &&
        item.content.length > 0 &&
        item.content.length <= 40 &&
        item.content.every(
          (entry) =>
            ++nodes <= 250 &&
            isRecord(entry) &&
            entry.type === 'listItem' &&
            Array.isArray(entry.content) &&
            entry.content.length > 0 &&
            entry.content.length <= 10 &&
            entry.content.every(paragraph),
        )
      );
    return false;
  });
}

export function legacyDescriptionDocument(description: string): DescriptionDocument {
  return {
    type: 'doc',
    content: description
      ? description.split(/\r?\n/).map((line) => ({
          type: 'paragraph' as const,
          ...(line ? { content: [{ type: 'text' as const, text: line }] } : {}),
        }))
      : [{ type: 'paragraph' }],
  };
}

export function descriptionPlainText(document: DescriptionDocument): string {
  const inline = (items?: DescriptionInline[]) =>
    items?.map((item) => (item.type === 'text' ? item.text : '\n')).join('') ?? '';
  return document.content
    .map((item) => {
      if (item.type === 'image') return '';
      if (item.type === 'bulletList' || item.type === 'orderedList')
        return item.content.map((entry) => entry.content.map((p) => inline(p.content)).join('\n')).join('\n');
      if (item.type === 'paragraph' || item.type === 'heading') return inline(item.content);
      return '';
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}
