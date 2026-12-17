import rateLimit from 'express-rate-limit';

export const scanLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Terlalu banyak permintaan pemindaian. Coba lagi dalam satu menit.',
    },
  },
});
