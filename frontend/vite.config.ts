import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { format as formatCode } from 'prettier';
import { en } from './src/locales/en';
import { it } from './src/locales/it';
export default defineConfig({
  root: fileURLToPath(new URL('./', import.meta.url)),
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'panda-localized-manifests',
      async buildStart() {
        const base = JSON.parse(
          await readFile(new URL('public/manifest.webmanifest', import.meta.url), 'utf8')
        ) as Record<string, unknown>;
        await Promise.all(
          (
            [
              ['en', en],
              ['it', it],
            ] as const
          ).map(async ([locale, catalog]) =>
            writeFile(
              new URL(
                `public/manifest${locale === 'it' ? '.it' : ''}.webmanifest`,
                import.meta.url
              ),
              await formatCode(
                JSON.stringify({
                  ...base,
                  name: catalog.m370,
                  short_name: catalog.m370,
                  description: catalog.m394,
                  lang: locale,
                }),
                { parser: 'json', printWidth: 100 }
              )
            )
          )
        );
      },
    },
    {
      name: 'panda-app-shell',
      apply: 'build',
      async closeBundle() {
        const output = new URL('../dist/frontend/', import.meta.url);
        const assets = await readdir(new URL('assets/', output));
        const urls = [
          '/',
          '/index.html',
          '/icon-192.png',
          '/icon-512.png',
          '/apple-touch-icon.png',
          '/logo.svg',
          '/manifest.webmanifest',
          '/manifest.it.webmanifest',
          ...assets.map((name) => `/assets/${name}`),
        ];
        const worker = await readFile(new URL('public/sw.js', import.meta.url), 'utf8');
        const shellContents = await Promise.all(
          urls.filter((url) => url !== '/').map((url) => readFile(new URL(url.slice(1), output)))
        );
        const version = createHash('sha256')
          .update(worker)
          .update(Buffer.concat(shellContents))
          .update(JSON.stringify(urls))
          .digest('hex')
          .slice(0, 16);
        await writeFile(
          new URL('sw.js', output),
          worker
            .replace("'panda-shell-dev'", JSON.stringify(`panda-shell-${version}`))
            .replace(
              /const SHELL_URLS = \[[\s\S]*?\];/,
              `const SHELL_URLS = ${JSON.stringify(urls)};`
            )
        );
      },
    },
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { outDir: '../dist/frontend', emptyOutDir: true },
});
