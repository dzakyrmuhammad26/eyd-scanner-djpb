import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import scanRoutes from './routes/scan.routes.js';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.clientOrigin,
    methods: ['GET', 'POST'],
  })
);
app.use(express.json({ limit: '15mb' }));

app.use('/api', scanRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
