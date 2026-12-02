import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { useApp } from './helpers/app.js';
import { AccessService } from '../../src/services/access.service.js';
import { AttachmentService } from '../../src/services/attachment.service.js';
import { ActivityService } from '../../src/services/activity.service.js';
import { LocalStorageProvider } from '../../src/services/storage/storage-provider.js';
import {
  ActivityOrigin,
  ActivityType,
  TaskActivity,
} from '../../src/models/task-activity.entity.js';
import { TaskAttachment } from '../../src/models/task-attachment.entity.js';
import request from 'supertest';
import { actorContext } from '../../src/utils/actor.js';
import { User } from '../../src/models/user.entity.js';
import { ProjectMember } from '../../src/models/project-member.entity.js';
import { TaskService } from '../../src/services/task.service.js';
import { randomUUID } from 'node:crypto';
import { validateSync } from 'class-validator';
import { UploadAttachmentDto } from '../../src/dto/attachment.dto.js';

let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'panda-attachments-'));
  vi.stubEnv('ATTACHMENT_STORAGE', 'local');
  vi.stubEnv('ATTACHMENT_LOCAL_DIR', directory);
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
const app = useApp();
const actor = { name: 'Attachment tester', origin: ActivityOrigin.USER };
function services() {
  const source = app.dataSource();
  const storage = new LocalStorageProvider(directory);
  const activity = new ActivityService(
    new AccessService(source),
    source.getRepository(TaskActivity)
  );
  return {
    service: new AttachmentService(new AccessService(source), source, storage, activity),
    storage,
    activity,
  };
}
async function fixture() {
  const { list } = await app.workspace();
  return app.task(list.id);
}
async function body(stream: Readable) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}
const metadata = { name: 'résumé.txt', mimeType: 'text/plain' };
describe('attachments with local storage on the dedicated test database', () => {
  it('rejects malformed Unicode filenames while accepting supplementary Unicode characters', () => {
    const dto = Object.assign(new UploadAttachmentDto(), metadata);
    dto.name = 'broken-\ud800.txt';
    expect(validateSync(dto)).toHaveLength(1);
    dto.name = 'report-😀.txt';
    expect(validateSync(dto)).toEqual([]);
  });
  it('scopes inline images to their task and strips references from copies and other rich text', async () => {
    const { project, list } = await app.workspace();
    const task = await app.task(list.id);
    const sibling = await app.task(list.id);
    const privateTask = await fixture();
    const { service } = services();
    const upload = (taskId: string) =>
      service.upload(
        taskId,
        { name: 'photo.png', mimeType: 'image/png' },
        Readable.from(Buffer.from('image')),
        actor
      );
    const own = await upload(task.id);
    const other = await upload(sibling.id);
    const hidden = await upload(privateTask.id);
    const image = (id: string) =>
      `<img src="/api/attachments/${id}/download?inline=true" alt="Photo" />`;
    const user = await app
      .dataSource()
      .manager.save(User, { email: 'images@example.com', name: 'Member' });
    await app
      .dataSource()
      .manager.insert(ProjectMember, { projectId: project.id, userId: user.id });
    const member = { ...actor, userId: user.id };
    const tasks = app.application().get(TaskService);
    const updated = await actorContext.run(member, () =>
      tasks.update(
        task.id,
        { description: `<p>Keep text</p>${image(own.id)}${image(other.id)}${image(hidden.id)}` },
        member
      )
    );
    expect(updated.description).toBe(`<p>Keep text</p>${image(own.id)}`);
    await expect(actorContext.run(member, () => service.download(hidden.id))).rejects.toMatchObject(
      {
        errorCode: 'ATTACHMENT_NOT_FOUND',
      }
    );
    const copy = await tasks.duplicate(task.id, {}, actor);
    expect(copy.description).toBe('<p>Keep text</p>');
    expect(await service.list(copy.id)).toEqual([]);
    const created = await app.task(list.id, 'No borrowed images', { description: image(own.id) });
    expect(created.description).toBe('');
    const comment = await app.api.post<{ body: string }>(`/tasks/${task.id}/comments`, {
      body: `<p>Comment</p>${image(own.id)}`,
    });
    expect(comment.body).toBe('<p>Comment</p>');
    const updatedList = await app.api.patch<{ description: string }>(`/lists/${list.id}`, {
      description: `<p>List</p>${image(own.id)}`,
    });
    expect(updatedList.description).toBe('<p>List</p>');
    for (const attachment of [own, other, hidden]) await service.delete(attachment.id, actor);
  });
  it('cleans up bytes left by a failed storage write', async () => {
    const task = await fixture();
    const { service, storage } = services();
    const put = storage.put.bind(storage);
    vi.spyOn(storage, 'put').mockImplementationOnce(async (key, data) => {
      await put(key, data);
      throw new Error('Write acknowledgement failed');
    });
    await expect(
      service.upload(task.id, metadata, Readable.from(Buffer.from('partial')), actor)
    ).rejects.toMatchObject({ errorCode: 'ATTACHMENT_STORAGE_ERROR' });
    expect(await readdir(directory)).toEqual([]);
    expect(await service.list(task.id)).toEqual([]);
  });
  it('persists bytes and metadata, downloads exactly, deletes, and records both activities', async () => {
    const task = await fixture();
    const { service } = services();
    const data = Buffer.from('Attachment content\n');
    const file = await service.upload(task.id, metadata, Readable.from(data), actor);
    expect(file).toMatchObject({
      originalName: metadata.name,
      mimeType: metadata.mimeType,
      sizeBytes: String(data.length),
      uploadedBy: actor.name,
    });
    expect(file).not.toHaveProperty('storageKey');
    expect(await service.list(task.id)).toEqual([file]);
    expect(await body((await service.download(file.id)).stream)).toEqual(data);
    await service.delete(file.id, actor);
    expect(await service.list(task.id)).toEqual([]);
    await expect(service.download(file.id)).rejects.toMatchObject({
      errorCode: 'ATTACHMENT_NOT_FOUND',
    });
    const events = await app
      .dataSource()
      .manager.find(TaskActivity, { where: { taskId: task.id } });
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining([ActivityType.ATTACHMENT_ADDED, ActivityType.ATTACHMENT_REMOVED])
    );
    expect(await readdir(directory)).toEqual([]);
  });
  it('rejects unknown tasks, empty files and size overflow without storing files', async () => {
    const { service } = services();
    await expect(
      service.upload(randomUUID(), metadata, Readable.from(Buffer.from('a')), actor)
    ).rejects.toMatchObject({ errorCode: 'TASK_NOT_FOUND' });
    const task = await fixture();
    await expect(service.upload(task.id, metadata, Readable.from([]), actor)).rejects.toMatchObject(
      { errorCode: 'VALIDATION_FAILED' }
    );
    vi.stubEnv('ATTACHMENT_MAX_BYTES', '3');
    try {
      await expect(
        service.upload(
          task.id,
          metadata,
          Readable.from([Buffer.from('ab'), Buffer.from('cd')]),
          actor
        )
      ).rejects.toMatchObject({ errorCode: 'ATTACHMENT_TOO_LARGE' });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await readdir(directory)).toEqual([]);
    expect(await service.list(task.id)).toEqual([]);
  });
  it('rolls back metadata and activity and removes uploaded bytes when the transaction fails', async () => {
    const task = await fixture();
    const { service, activity } = services();
    vi.spyOn(activity, 'record').mockRejectedValueOnce(new Error('Activity write failed'));
    await expect(
      service.upload(task.id, metadata, Readable.from(Buffer.from('x')), actor)
    ).rejects.toThrow('Activity write failed');
    expect(await service.list(task.id)).toEqual([]);
    expect(await readdir(directory)).toEqual([]);
  });
  it('keeps metadata on storage errors and rejects local path traversal', async () => {
    const task = await fixture();
    const { service, storage } = services();
    const file = await service.upload(task.id, metadata, Readable.from(Buffer.from('x')), actor);
    vi.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('Disk unavailable'));
    await expect(service.delete(file.id, actor)).rejects.toMatchObject({
      errorCode: 'ATTACHMENT_STORAGE_ERROR',
    });
    expect(await service.list(task.id)).toHaveLength(1);
    await expect(storage.get('../outside')).rejects.toThrow('Invalid storage key');
    await service.delete(file.id, actor);
  });
  it('returns an application error when a stored file is missing', async () => {
    const task = await fixture();
    const { service, storage } = services();
    const file = await service.upload(task.id, metadata, Readable.from(Buffer.from('x')), actor);
    const row = await app.dataSource().manager.findOneByOrFail(TaskAttachment, { id: file.id });
    await storage.delete(row.storageKey);
    await expect(service.download(file.id)).rejects.toMatchObject({
      errorCode: 'ATTACHMENT_STORAGE_ERROR',
    });
    await service.delete(file.id, actor);
  });
  it('validates HTTP metadata, enforces the streamed limit and downloads with safe headers', async () => {
    const task = await fixture();
    const endpoint = `/api/tasks/${task.id}/attachments`;
    await request(app.httpServer())
      .post(endpoint)
      .query({ name: '../unsafe', mimeType: 'text/plain' })
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('x'))
      .expect(400);
    vi.stubEnv('ATTACHMENT_MAX_BYTES', '3');
    try {
      const tooLarge = await request(app.httpServer())
        .post(endpoint)
        .query(metadata)
        .set('Content-Type', 'application/octet-stream')
        .send(Buffer.from('large'))
        .expect(413);
      expect(tooLarge.body.errorCode).toBe('ATTACHMENT_TOO_LARGE');
    } finally {
      vi.unstubAllEnvs();
    }
    const uploaded = await request(app.httpServer())
      .post(endpoint)
      .query(metadata)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('abc'))
      .expect(201);
    const file = uploaded.body as { id: string };
    const downloaded = await request(app.httpServer())
      .get(`/api/attachments/${file.id}/download`)
      .expect(200);
    expect(downloaded.headers['content-type']).toBe('application/octet-stream');
    expect(downloaded.headers['content-disposition']).toContain('attachment;');
    expect(downloaded.headers['content-disposition']).toContain('UTF-8');
    expect(downloaded.body).toEqual(Buffer.from('abc'));
    await request(app.httpServer()).delete(`/api/attachments/${file.id}`).expect(204);
  });
  it('allows inline raster images and PDF while keeping active content as downloads', async () => {
    const task = await fixture();
    const { service } = services();
    for (const mimeType of ['image/png', 'application/pdf', 'image/svg+xml', 'text/html']) {
      const file = await service.upload(
        task.id,
        { name: 'preview', mimeType },
        Readable.from(Buffer.from('preview bytes')),
        actor
      );
      const result = await request(app.httpServer())
        .get(`/api/attachments/${file.id}/download?inline=true`)
        .expect(200);
      const isPassive = mimeType === 'image/png' || mimeType === 'application/pdf';
      expect(result.headers['content-type']).toBe(
        isPassive ? mimeType : 'application/octet-stream'
      );
      expect(result.headers['content-disposition']).toContain(
        isPassive ? 'inline;' : 'attachment;'
      );
      expect(result.headers['x-content-type-options']).toBe('nosniff');
      await service.delete(file.id, actor);
      await request(app.httpServer())
        .get(`/api/attachments/${file.id}/download?inline=true`)
        .expect(404);
    }
  });
  it('does not delete the file when recording a removal activity fails', async () => {
    const task = await fixture();
    const { service, activity } = services();
    const file = await service.upload(task.id, metadata, Readable.from(Buffer.from('data')), actor);
    vi.spyOn(activity, 'record').mockRejectedValueOnce(new Error('Activity write failed'));
    await expect(service.delete(file.id, actor)).rejects.toThrow('Activity write failed');
    expect(await body((await service.download(file.id)).stream)).toEqual(Buffer.from('data'));
    await service.delete(file.id, actor);
  });
});
