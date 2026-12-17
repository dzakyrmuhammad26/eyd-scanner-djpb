import path from 'node:path';
import multer from 'multer';
import { env } from '../config/env.js';
import { ALLOWED_DOCUMENT_EXTENSIONS } from '../constants/document.constants.js';
import { AppError } from '../utils/appError.js';

const storage = multer.memoryStorage();

export const uploadDocument = multer({
  storage,
  limits: {
    fileSize: env.maxFileSizeBytes,
    files: 1,
  },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
      return cb(
        new AppError(
          400,
          'UNSUPPORTED_FILE_TYPE',
          'Format file tidak didukung. Hanya file .docx dan .pdf digital yang diizinkan.'
        )
      );
    }
    return cb(null, true);
  },
});
