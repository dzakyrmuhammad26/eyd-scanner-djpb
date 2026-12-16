import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getDictionariesSummary,
  getHealth,
  handleExportDocx,
  handleExportPdf,
  handleScanFile,
  handleScanText,
} from '../controllers/scan.controller.js';
import { uploadDocument } from '../middlewares/upload.middleware.js';

const router = Router();

const scanLimiter = rateLimit({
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

router.get('/health', getHealth);
router.get('/dictionaries/summary', getDictionariesSummary);
router.post('/scan/file', scanLimiter, uploadDocument.single('document'), handleScanFile);
router.post('/scan/text', scanLimiter, handleScanText);
router.post('/export/docx', scanLimiter, uploadDocument.single('document'), handleExportDocx);
router.post('/export/pdf', scanLimiter, uploadDocument.single('document'), handleExportPdf);

export default router;
