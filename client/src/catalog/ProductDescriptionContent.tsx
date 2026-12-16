import * as React from 'react';
import type { DescriptionDocument, DescriptionInline } from './product-description';
import { catalogImageSrc } from '../api';

function inlineContent(content?: DescriptionInline[]) {
  return content?.map((node, index) => {
    if (node.type === 'hardBreak') return <br key={index} />;
    let value: React.ReactNode = node.text;
    if (node.marks?.some((mark) => mark.type === 'bold')) value = <strong>{value}</strong>;
    if (node.marks?.some((mark) => mark.type === 'italic')) value = <em>{value}</em>;
    return <span key={index}>{value}</span>;
  });
}

export default function ProductDescriptionContent({ document }: { document: DescriptionDocument }) {
  return (
    <div className="mt-3 max-w-3xl space-y-4 text-sm leading-7 text-secondary-text">
      {document.content.map((node, index) => {
        if (node.type === 'paragraph') return <p key={index}>{inlineContent(node.content)}</p>;
        if (node.type === 'heading')
          return node.attrs.level === 2 ? (
            <h4 key={index} className="text-lg font-semibold text-ink">
              {inlineContent(node.content)}
            </h4>
          ) : (
            <h5 key={index} className="font-semibold text-ink">
              {inlineContent(node.content)}
            </h5>
          );
        if (node.type === 'image')
          return (
            <figure
              key={index}
              className="w-full max-w-xs overflow-hidden rounded-md border border-line bg-surface-muted"
            >
              <img
                src={catalogImageSrc(node.attrs.src)}
                alt={node.attrs.alt}
                loading="lazy"
                className="mx-auto max-h-60 max-w-full object-contain"
              />
            </figure>
          );
        const items = node.content.map((item, itemIndex) => (
          <li key={itemIndex}>
            {item.content.map((paragraph, paragraphIndex) => (
              <p key={paragraphIndex}>{inlineContent(paragraph.content)}</p>
            ))}
          </li>
        ));
        return node.type === 'bulletList' ? (
          <ul key={index} className="list-disc space-y-1 pl-6">
            {items}
          </ul>
        ) : (
          <ol key={index} className="list-decimal space-y-1 pl-6">
            {items}
          </ol>
        );
      })}
    </div>
  );
}
