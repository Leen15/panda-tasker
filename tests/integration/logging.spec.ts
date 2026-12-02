import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { useApp } from './helpers/app.js';
import { ProjectService } from '../../src/services/project.service.js';

describe('backend logging', () => {
  const app = useApp();
  afterEach(() => vi.restoreAllMocks());
  it('logs HTTP completion and handled/unhandled errors without request or exception secrets', async () => {
    const outputLog = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await request(app.httpServer())
      .get('/api/projects')
      .set('X-Forwarded-For', '203.0.113.7')
      .set('User-Agent', 'test-agent')
      .expect(200);
    expect(outputLog).toHaveBeenCalledWith(
      expect.stringMatching(/^203\.0\.113\.7 .*"GET \/api\/projects HTTP\/1\.1" 200 .*"test-agent"/)
    );
    await request(app.httpServer())
      .post('/api/projects')
      .send({ password: 'private-body' })
      .expect(400);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('VALIDATION_FAILED'));
    vi.spyOn(app.application().get(ProjectService), 'list').mockRejectedValue(
      new Error('private-exception')
    );
    await request(app.httpServer()).get('/api/projects').expect(500);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('500 HTTP_500'));
    const output = JSON.stringify([outputLog.mock.calls, warn.mock.calls, error.mock.calls]);
    for (const secret of ['private-body', 'private-exception'])
      expect(output).not.toContain(secret);
  });
});
