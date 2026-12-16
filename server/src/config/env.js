import dotenv from 'dotenv';

dotenv.config();

const maxMb = Number(process.env.MAX_FILE_SIZE_MB) || 30;

export const env = {
  port: Number(process.env.PORT) || 4000,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  maxFileSizeBytes: maxMb * 1024 * 1024,
  maxFileSizeMb: maxMb,
  nodeEnv: process.env.NODE_ENV || 'development',
};
