import { describe, expect, it } from 'vitest';
import { taskDescriptionPreview } from '../../src/utils/rich-text.js';

describe('task description previews', () => {
  it('omits empty editor markup and non-breaking whitespace', () => {
    expect(taskDescriptionPreview('<p><br></p>')).toBe('');
    expect(taskDescriptionPreview('<p>&nbsp; &#160;</p>')).toBe('');
  });
  it('preserves word boundaries and decodes text without returning executable markup', () => {
    expect(
      taskDescriptionPreview('<p>A &amp; B</p><p>&lt;example&gt;</p><script>secret()</script>')
    ).toBe('A & B <example>');
  });
  it('bounds long previews without breaking unicode characters', () => {
    expect([...taskDescriptionPreview(`<p>${'🐼'.repeat(300)}</p>`)]).toHaveLength(240);
    expect(taskDescriptionPreview('x'.repeat(300))).toBe(`${'x'.repeat(239)}…`);
  });
});
