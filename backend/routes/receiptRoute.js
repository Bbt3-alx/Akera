import express from 'express';
import { verifyReceipt } from '../controllers/receipt.controller.js';
import { catchAsync } from '../middlewares/errorHandler.js';

const router = express.Router();

router.get('/verify/:reference', catchAsync(verifyReceipt));

export default router;