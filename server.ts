import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { handleWorkerRequest } from './workers/index';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '5mb' }));

  // Proxy /api/* requests through the unified Cloudflare Worker fetch handler
  app.all('/api/*', async (req, res) => {
    try {
      const protocol = req.protocol || 'http';
      const host = req.get('host') || `localhost:${PORT}`;
      const url = `${protocol}://${host}${req.originalUrl}`;
      const headers = new Headers();
      for (const [key, val] of Object.entries(req.headers)) {
        if (typeof val === 'string') headers.set(key, val);
        else if (Array.isArray(val)) headers.set(key, val.join(', '));
      }

      const init: RequestInit = {
        method: req.method,
        headers,
      };
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined) {
        init.body = JSON.stringify(req.body);
      }

      const webReq = new Request(url, init);
      const resolvedEnv =
        process.env.ENVIRONMENT ||
        (process.env.NODE_ENV === 'production' ? 'production' : 'development');
      const isProd = resolvedEnv.toLowerCase() === 'production' || process.env.NODE_ENV === 'production';

      const webRes = await handleWorkerRequest(webReq, {
        ENVIRONMENT: isProd ? 'production' : resolvedEnv,
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        SUPABASE_URL: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
        SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
        META_PIXEL_ID: process.env.META_PIXEL_ID || process.env.VITE_META_PIXEL_ID,
        META_CAPI_ACCESS_TOKEN: process.env.META_CAPI_ACCESS_TOKEN,
        META_TEST_EVENT_CODE: process.env.META_TEST_EVENT_CODE,
        ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
        GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
        TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
        APPROVED_PREVIEW_HOSTS: process.env.APPROVED_PREVIEW_HOSTS,
        // TODO: REMOVE BEFORE PRODUCTION
        ENABLE_MOCK_FALLBACK: isProd ? 'false' : process.env.ENABLE_MOCK_FALLBACK || 'true',
      });

      res.status(webRes.status);
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const text = await webRes.text();
      res.send(text);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Local worker bridge error.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fuglu Collection SPA + Worker Bridge running at http://localhost:${PORT}`);
  });
}

void startServer();
