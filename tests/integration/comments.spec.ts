import { describe, expect, it } from 'vitest';
import type { CommentResponse } from '../../src/services/comment.service.js';
import type { TaskDetail } from '../../src/services/task.service.js';
import { useApp } from './helpers/app.js';

describe('Comments', () => {
  const { api, workspace, task } = useApp();

  it('creates a sanitized comment retaining safe formatting', async () => {
    const { list: l } = await workspace();
    const t = await task(l.id);
    const comment = await api.post<CommentResponse>(`/tasks/${t.id}/comments`, {
      body: '<p><strong>Safe</strong><script>alert(1)</script><a href="javascript:alert(2)">link</a></p>',
    });
    expect(comment.body).toContain('<strong>Safe</strong>');
    expect(comment.body).not.toMatch(/script|javascript:|alert\(/i);
    expect(comment.editedAt).toBeNull();
    expect(await api.get(`/tasks/${t.id}/comments`)).toEqual([comment]);
    expect((await api.get<TaskDetail>(`/tasks/${t.id}`)).commentCount).toBe(1);
  });

  it.each(['', '<p>  </p>', '<script>alert(1)</script>'])(
    'rejects empty content %j after sanitization',
    async (body) => {
      const { list: l } = await workspace();
      const t = await task(l.id);
      await api.error('post', `/tasks/${t.id}/comments`, { body }, 'VALIDATION_FAILED');
      expect(await api.get(`/tasks/${t.id}/comments`)).toEqual([]);
    }
  );

  it('persists edits with editedAt and hides deleted comments from lists/counts', async () => {
    const { list: l } = await workspace();
    const t = await task(l.id);
    const a = await api.post<CommentResponse>(`/tasks/${t.id}/comments`, {
      body: '<p>Original</p>',
    });
    const b = await api.post<CommentResponse>(`/tasks/${t.id}/comments`, { body: '<p>Keep</p>' });
    const edited = await api.patch<CommentResponse>(`/comments/${a.id}`, { body: '<p>Edited</p>' });
    expect(edited).toMatchObject({
      id: a.id,
      body: '<p>Edited</p>',
      editedAt: expect.any(String),
      createdAt: a.createdAt,
    });
    expect(await api.get(`/tasks/${t.id}/comments`)).toEqual([edited, b]);
    await api.delete(`/comments/${a.id}`);
    expect(await api.get(`/tasks/${t.id}/comments`)).toEqual([b]);
    expect((await api.get<TaskDetail>(`/tasks/${t.id}`)).commentCount).toBe(1);
  });
});
