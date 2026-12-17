import { Router } from 'express';
import {
  getHealth,
  handleExportDocx,
  handleExportPdf,
  handleScanFile,
  handleScanText,
} from '../controllers/scan.controller.js';
import { scanLimiter } from '../middlewares/rateLimit.middleware.js';
import { uploadDocument } from '../middlewares/upload.middleware.js';

const router = Router();

router.get('/health', getHealth);
router.post('/scan/file', scanLimiter, uploadDocument.single('document'), handleScanFile);
router.post('/scan/text', scanLimiter, handleScanText);
router.post('/export/docx', scanLimiter, uploadDocument.single('document'), handleExportDocx);
router.post('/export/pdf', scanLimiter, uploadDocument.single('document'), handleExportPdf);

export default router;
