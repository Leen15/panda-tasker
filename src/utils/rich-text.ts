import sanitizeHtml from 'sanitize-html';

// Allowlist matching the Tiptap extensions used by the frontend.
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'img',
    'p',
    'br',
    'hr',
    'strong',
    'b',
    'em',
    'i',
    's',
    'u',
    'code',
    'pre',
    'blockquote',
    'h1',
    'h2',
    'h3',
    'ul',
    'ol',
    'li',
    'a',
    'label',
    'input',
    'span',
    'div',
  ],
  allowedAttributes: {
    img: ['src', 'alt'],
    a: ['href', 'target', 'rel'],
    ul: ['data-type'],
    ol: ['start'],
    li: ['data-type', 'data-checked'],
    input: ['type', 'checked', 'disabled'],
    code: ['class'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedClasses: { code: [/^language-[\w-]+$/] },
  transformTags: {
    input: sanitizeHtml.simpleTransform('input', { disabled: '' }),
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer nofollow', target: '_blank' }),
  },
};

// Image references are opt-in and must come from this task's attachment metadata.
export function sanitizeRichText(html: string, attachmentIds: readonly string[] = []): string {
  const allowedSources = new Set(
    attachmentIds.map((id) => `/api/attachments/${id}/download?inline=true`)
  );
  return sanitizeHtml(html, {
    ...OPTIONS,
    exclusiveFilter: (frame) =>
      (frame.tag === 'input' && frame.attribs.type !== 'checkbox') ||
      (frame.tag === 'img' && !allowedSources.has(frame.attribs.src ?? '')),
  }).trim();
}

export function richTextToPlain(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }).replace(/\s+/g, ' ').trim();
}

// Preserve word boundaries between blocks while dropping formatting and decoding entities.
export function richTextSearchText(html: string): string {
  if (!html) return '';
  const separated = html.replace(/<(?:br\b[^>]*|\/(?:p|div|h[1-6]|li|pre|blockquote))>/gi, ' ');
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>' };
  return richTextToPlain(separated)
    .replace(/&(amp|lt|gt);/g, (_, entity: string) => entities[entity])
    .replace(/\s+/g, ' ')
    .trim();
}

// Plain text for compact previews; render the result as text, never as HTML.
export function taskDescriptionPreview(html: string): string {
  const plain = richTextSearchText(html);
  const characters = [...plain];
  return characters.length > 240 ? `${characters.slice(0, 239).join('').trimEnd()}…` : plain;
}
