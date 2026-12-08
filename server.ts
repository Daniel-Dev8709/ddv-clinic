import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import { createApiApp } from './server/api.ts';

async function startServer() {
  const app = createApiApp();
  const distDir = path.resolve(process.cwd(), 'dist');
  const indexHtml = path.join(distDir, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && fs.existsSync(indexHtml));

  // Health endpoint for Cloud Run & preview readiness checks
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true, mode: isProd ? 'production' : 'development' });
  });

  if (isProd) {
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        index: 'index.html',
      }),
    );
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'Rota de API não encontrada.' });
    });
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Aplicação em preparação. Atualize a página em instantes.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `DDV CLINIC server (${isProd ? 'production' : 'development'}) running on http://0.0.0.0:${port}`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
