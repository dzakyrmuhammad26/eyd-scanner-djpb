import { Router } from 'express';
import scanRoutes from './scan.routes.js';

const router = Router();

router.use('/', scanRoutes);

export default router;
