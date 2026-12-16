import multer from 'multer';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';

export function notFoundHandler(req, _res, next) {
  next(
    new AppError(
      404,
      'ROUTE_NOT_FOUND',
      `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`
    )
  );
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        error: {
          code: 'FILE_TOO_LARGE',
          message: `Ukuran file melebihi batas maksimal ${env.maxFileSizeMb} MB.`,
        },
      });
    }

    return res.status(400).json({
      success: false,
      error: {
        code: 'UPLOAD_ERROR',
        message: err.message || 'Terjadi kesalahan saat mengunggah file.',
      },
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(env.nodeEnv !== 'production' && err.details ? { details: err.details } : {}),
      },
    });
  }

  // SyntaxError dari express.json() ketika body JSON tidak valid
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Format JSON pada request body tidak valid.',
      },
    });
  }

  if (env.nodeEnv !== 'production') {
    console.error('[Unhandled Error]', err);
  }

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Terjadi kesalahan internal pada server.',
    },
  });
}
