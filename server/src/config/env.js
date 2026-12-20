import dotenv from 'dotenv';

dotenv.config();

const maxMb = Number(process.env.MAX_FILE_SIZE_MB) || 30;
const rawOrigins = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const clientOrigins = rawOrigins
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export const env = {
  port: Number(process.env.PORT) || 4000,
  clientOrigin: clientOrigins[0] || 'http://localhost:5173',
  clientOrigins,
  maxFileSizeBytes: maxMb * 1024 * 1024,
  maxFileSizeMb: maxMb,
  nodeEnv: process.env.NODE_ENV || 'development',
};
