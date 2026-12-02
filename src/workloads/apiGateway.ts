import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { AppModule } from '../modules/app.module.js';
import { configureApp } from './configure-app.js';

const logger = new Logger('API Gateway');

function isApiPath(path: string): boolean {
  return path === '/api' || path.startsWith('/api/') || path === '/mcp' || path.startsWith('/mcp/');
}

export default async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  const server = app.getHttpAdapter().getInstance() as express.Express;

  if (process.env.NODE_ENV === 'development') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      configFile: resolve('frontend/vite.config.ts'),
      root: resolve('frontend'),
      appType: 'spa',
      server: { middlewareMode: true, hmr: { server: app.getHttpServer() } },
    });
    server.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (isApiPath(req.path)) return next();
      vite.middlewares(req, res, next);
    });
    const closeVite = () => void vite.close();
    process.once('SIGTERM', closeVite);
    process.once('SIGINT', closeVite);
  } else {
    const dir = resolve('dist/frontend');
    if (!existsSync(resolve(dir, 'index.html')))
      logger.warn('Missing frontend build: run npm run build');
    server.use(express.static(dir, { index: false }));
    server.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (req.method !== 'GET' || isApiPath(req.path) || !req.accepts('html')) return next();
      res.sendFile(resolve(dir, 'index.html'), (error) => {
        if (error) next(error);
      });
    });
  }

  const port = Number(process.env.PORT ?? process.env.API_PORT ?? 4000);
  // Without authentication the development server must never be reachable from the network.
  await app.listen(port, process.env.NODE_ENV === 'development' ? '127.0.0.1' : '0.0.0.0');
  logger.log(`Panda Tasker listening on port ${port}`);
}
