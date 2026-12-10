import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requireRole } from '../auth/authorization.js';
import { requireCsrf } from '../auth/csrf.js';
import { sendOrderError } from '../orders/order-errors.js';
import { readReturnEvidence, storeReturnEvidence } from '../orders/return-evidence-service.js';

const router = Router();
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
}).single('file');
router.use((_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
});
router.post('/', requireAuth, requireRole('CUSTOMER'), requireCsrf, (request, response) => {
  parse(request, response, async (error) => {
    if (error) {
      response
        .status(error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
        .json({ error: { code: 'EVIDENCE_INVALID', message: 'Ảnh không hợp lệ hoặc vượt 5 MiB.' } });
      return;
    }
    try {
      if (!request.file) {
        response.status(400).json({ error: { code: 'EVIDENCE_INVALID', message: 'Hãy chọn một ảnh.' } });
        return;
      }
      response
        .status(201)
        .json(
          await storeReturnEvidence(
            String(request.authUser!._id),
            request.file.buffer,
            request.file.mimetype,
          ),
        );
    } catch (failure) {
      sendOrderError(response, failure);
    }
  });
});
router.get('/:id', requireAuth, requireRole('CUSTOMER', 'ADMIN'), async (request, response) => {
  try {
    const id = request.params.id;
    if (typeof id !== 'string') {
      response.sendStatus(404);
      return;
    }
    const role = request.authUser!.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER';
    const result = await readReturnEvidence(String(request.authUser!._id), role, id);
    response.setHeader('Content-Type', result.contentType);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Disposition', 'inline');
    response.status(200).send(result.bytes);
  } catch (failure) {
    sendOrderError(response, failure);
  }
});
export default router;
