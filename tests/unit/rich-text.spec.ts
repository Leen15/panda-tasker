import { describe, expect, it } from 'vitest';
import { sanitizeRichText } from '../../src/utils/rich-text.js';

describe('Task rich text allowlist', () => {
  it('preserves task editor nodes, marks and safe links without executable attributes', () => {
    const html = sanitizeRichText(
      '<h2>Heading</h2><blockquote><p><strong>Bold</strong><em>Italic</em><u>Underlined</u><s>Strike</s></p></blockquote><ol start="3"><li>Item</li></ol><pre><code class="language-ts">const a = 1;</code></pre><p><a href="https://example.com" onclick="alert(1)">Link</a><a href="javascript:alert(1)">Bad</a></p>'
    );
    expect(html).toContain('<h2>Heading</h2>');
    expect(html).toContain('<blockquote>');
    expect(html).toContain('<u>Underlined</u>');
    expect(html).toContain('<ol start="3">');
    expect(html).toContain('class="language-ts"');
    expect(html).toContain('href="https://example.com"');
    expect(html).not.toMatch(/onclick|javascript:/);
  });
  it('allows only same-app attachment preview images and removes unsafe attributes', () => {
    const src = '/api/attachments/12345678-1234-1234-1234-123456789abc/download?inline=true';
    expect(
      sanitizeRichText(
        `<img src="${src}" alt="Photo" onerror="alert(1)" srcset="https://evil.test/a">`,
        ['12345678-1234-1234-1234-123456789abc']
      )
    ).toBe(`<img src="${src}" alt="Photo" />`);
    expect(sanitizeRichText(`<img src="${src}">`)).toBe('');
    expect(sanitizeRichText(`<img src="${src}">`, ['aaaaaaaa-1234-1234-1234-123456789abc'])).toBe(
      ''
    );
    for (const unsafe of [
      'https://evil.test/image.png',
      '//evil.test/image.png',
      'data:image/png;base64,AAA',
      '/api/attachments/../evil/download?inline=true',
      `${src}&redirect=https://evil.test`,
      'javascript:alert(1)',
    ])
      expect(sanitizeRichText(`<img src="${unsafe}">`)).toBe('');
  });
  it('keeps checklist structure and checked state, with disabled read-only checkboxes', () => {
    const html = sanitizeRichText(
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>Done</p></div></li></ul><input type="text" value="bad">'
    );
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('checked');
    expect(html).toContain('disabled');
    expect(html).toContain('<div><p>Done</p></div>');
    expect(html).not.toContain('type="text"');
  });
});
