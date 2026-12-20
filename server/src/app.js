import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import scanRoutes from './routes/scan.routes.js';

const app = express();

// Wajib agar express-rate-limit membaca IP asli pengguna di balik reverse proxy (Railway, Nginx, Cloudflare)
app.set('trust proxy', 1);

app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      // Izinkan request non-browser (curl/healthcheck) atau origin yang terdaftar di CLIENT_ORIGIN
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (env.clientOrigins.includes('*') || env.clientOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST'],
  })
);
app.use(express.json({ limit: '15mb' }));

app.use('/api', scanRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
