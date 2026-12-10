import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import mongoose, { Types, type ClientSession } from 'mongoose';
import RefundCase from '../models/RefundCase.js';
import ReturnRefundObligation from '../models/ReturnRefundObligation.js';
import Payment from '../models/Payment.js';
import Order from '../models/Order.js';
import User from '../models/User.js';
import PaymentEvent from '../models/PaymentEvent.js';
import RefundEvidence from '../models/RefundEvidence.js';
import VnpayDeliveryResolution from '../models/VnpayDeliveryResolution.js';
import { orderConflict, orderInvalid, orderNotFound, orderUnavailable } from '../orders/order-errors.js';
import { assertOrderTransactionReady } from '../orders/readiness.js';
import {
  privateUploadDirectory,
  readPrivateImageFile,
  unlinkPrivateImageFile,
} from '../uploads/private-image-storage.js';

const MAX_BYTES = 5 * 1024 * 1024;
const FORMAT_MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
type TargetKind = 'CASE' | 'RETURN' | 'VNPAY_DELIVERY';

async function directory(): Promise<string> {
  try {
    return await privateUploadDirectory('REFUND_EVIDENCE_UPLOAD_DIR');
  } catch {
    throw orderUnavailable('Thư mục lưu chứng từ hoàn tiền chưa sẵn sàng.');
  }
}

async function targetInfo(kind: TargetKind, targetId: string, adminId: string) {
  if (!Types.ObjectId.isValid(targetId) || !Types.ObjectId.isValid(adminId)) throw orderNotFound();
  assertOrderTransactionReady();
  if (!(await User.exists({ _id: adminId, role: 'ADMIN', isActive: true })))
    throw orderConflict('FORBIDDEN', 'Chỉ ADMIN được tải chứng từ hoàn tiền.');
  const refundCase = kind === 'CASE' ? await RefundCase.findById(targetId).lean().exec() : null;
  const obligation = kind === 'RETURN' ? await ReturnRefundObligation.findById(targetId).lean().exec() : null;
  const vnpayResolution =
    kind === 'VNPAY_DELIVERY' ? await VnpayDeliveryResolution.findById(targetId).lean().exec() : null;
  if (
    (kind === 'CASE' && !refundCase) ||
    (kind === 'RETURN' && !obligation) ||
    (kind === 'VNPAY_DELIVERY' && !vnpayResolution)
  )
    throw orderNotFound();
  const target = refundCase ?? obligation ?? vnpayResolution!;
  const [payment, order] = await Promise.all([
    Payment.findById(target.paymentId).lean().exec(),
    Order.findById(target.orderId).lean().exec(),
  ]);
  if (!payment || !order || String(payment.orderId) !== String(order._id)) throw orderNotFound();
  if (
    refundCase?.demoOnly ||
    (obligation && (payment.demoOnly || order.demoOnly)) ||
    payment.demoOnly ||
    order.demoOnly ||
    payment.method === 'LOCAL_SIMULATOR' ||
    payment.providerId === 'LOCAL_SIMULATOR'
  ) {
    throw orderConflict('REFUND_DEMO_ONLY', 'Không tải hoặc ghi chứng từ hoàn cho hồ sơ mô phỏng.');
  }
  return {
    customerId: String(order.customerId),
    orderId: String(order._id),
    targetId: String(target._id),
    paymentId: String(payment._id),
  };
}

export async function storeAdminRefundEvidence(
  adminId: string,
  kind: TargetKind,
  targetId: string,
  files: Array<{ bytes: Buffer; mime: string }>,
): Promise<Array<{ id: string; contentType: string; sizeBytes: number }>> {
  if (!Array.isArray(files) || files.length < 1 || files.length > 5)
    throw orderInvalid('Chọn từ 1 đến 5 ảnh chứng từ.');
  const target = await targetInfo(kind, targetId, adminId);
  const normalized: Array<{ bytes: Buffer; contentType: (typeof FORMAT_MIME)[keyof typeof FORMAT_MIME] }> =
    [];
  for (const file of files) {
    if (
      !Buffer.isBuffer(file.bytes) ||
      file.bytes.length === 0 ||
      file.bytes.length > MAX_BYTES ||
      !Object.values(FORMAT_MIME).includes(file.mime as (typeof FORMAT_MIME)[keyof typeof FORMAT_MIME])
    ) {
      throw orderInvalid('Mỗi ảnh phải là JPEG, PNG hoặc WebP, tối đa 5 MiB.');
    }
    try {
      const image = sharp(file.bytes, { failOn: 'error', limitInputPixels: 40_000_000 });
      const metadata = await image.metadata();
      if (
        (metadata.format !== 'jpeg' && metadata.format !== 'png' && metadata.format !== 'webp') ||
        (metadata.pages ?? 1) !== 1 ||
        FORMAT_MIME[metadata.format as keyof typeof FORMAT_MIME] !== file.mime
      )
        throw new Error('Invalid image.');
      const contentType = FORMAT_MIME[metadata.format as keyof typeof FORMAT_MIME];
      const bytes = await image.rotate().toFormat(metadata.format).toBuffer();
      if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('Invalid decoded size.');
      normalized.push({ bytes, contentType });
    } catch {
      throw orderInvalid('Ảnh phải là JPEG, PNG hoặc WebP hợp lệ, tối đa 5 MiB.');
    }
  }

  return mongoose.connection.transaction(async (session) => {
    const written: Array<{ id: string; contentType: string; sizeBytes: number }> = [];
    for (const image of normalized) {
      const [record] = await RefundEvidence.create(
        [
          {
            customerId: new Types.ObjectId(target.customerId),
            orderId: new Types.ObjectId(target.orderId),
            targetKind: kind,
            targetId: new Types.ObjectId(target.targetId),
            uploadedBy: new Types.ObjectId(adminId),
            storageKey: randomBytes(32).toString('hex'),
            storageState: 'READY',
            contentType: image.contentType,
            sizeBytes: image.bytes.length,
            imageBytes: image.bytes,
          },
        ],
        { session },
      );
      written.push({
        id: String(record!._id),
        contentType: image.contentType,
        sizeBytes: image.bytes.length,
      });
    }
    return written;
  });
}

export async function attachRefundEvidence(
  input: {
    adminId: string;
    targetKind: TargetKind;
    targetId: Types.ObjectId;
    customerId: Types.ObjectId;
    orderId: Types.ObjectId;
    eventId: Types.ObjectId;
    evidenceIds: string[];
  },
  session: ClientSession,
): Promise<Types.ObjectId[]> {
  if (
    !Array.isArray(input.evidenceIds) ||
    input.evidenceIds.length < 1 ||
    input.evidenceIds.length > 5 ||
    input.evidenceIds.some((id) => !Types.ObjectId.isValid(id)) ||
    new Set(input.evidenceIds.map((id) => id.toLowerCase())).size !== input.evidenceIds.length
  ) {
    throw orderInvalid('Cần đính kèm từ 1 đến 5 ảnh chứng từ đã tải lên.');
  }
  const ids = input.evidenceIds.map((id) => new Types.ObjectId(id));
  for (const id of ids) {
    const attached = await RefundEvidence.updateOne(
      {
        _id: id,
        customerId: input.customerId,
        orderId: input.orderId,
        targetKind: input.targetKind,
        targetId: input.targetId,
        uploadedBy: input.adminId,
        paymentEventId: null,
        storageState: 'READY',
        createdAt: { $gt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
      { $set: { paymentEventId: input.eventId } },
      { session },
    ).exec();
    if (attached.modifiedCount !== 1)
      throw orderConflict(
        'REFUND_EVIDENCE_UNAVAILABLE',
        'Một hoặc nhiều ảnh không thuộc hồ sơ này, đã dùng hoặc đã hết hạn. Hãy tải ảnh lên lại.',
      );
  }
  return ids;
}

export async function readRefundEvidence(
  actorId: string,
  role: 'CUSTOMER' | 'ADMIN',
  evidenceId: string,
): Promise<{ contentType: string; bytes: Buffer; downloadName: string }> {
  if (!Types.ObjectId.isValid(actorId) || !/^[a-f\d]{24}$/i.test(evidenceId)) throw orderNotFound();
  const stagingCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const evidence = await RefundEvidence.findOne({
    _id: evidenceId,
    storageState: 'READY',
    ...(role === 'CUSTOMER' ? { customerId: actorId, paymentEventId: { $ne: null } } : {}),
    ...(role === 'ADMIN'
      ? {
          $or: [
            { paymentEventId: { $ne: null } },
            { paymentEventId: null, uploadedBy: actorId, createdAt: { $gt: stagingCutoff } },
          ],
        }
      : {}),
  })
    .lean()
    .exec();
  if (!evidence) throw orderNotFound();
  if (role === 'CUSTOMER') {
    const event = await PaymentEvent.findOne({
      _id: evidence.paymentEventId,
      refundEvidenceIds: evidence._id,
      eventKind: {
        $in: [
          'REFUND_TRANSFER_CONFIRMED',
          'RETURN_REFUND_TRANSFER_CONFIRMED',
          'VNPAY_DELIVERY_REFUND_TRANSFER_CONFIRMED',
        ],
      },
      orderId: evidence.orderId,
    })
      .lean()
      .exec();
    if (!event || !(await Order.exists({ _id: evidence.orderId, customerId: actorId })))
      throw orderNotFound();
  }
  const extension =
    evidence.contentType === 'image/jpeg' ? 'jpg' : evidence.contentType === 'image/png' ? 'png' : 'webp';
  const downloadName = `refund-receipt-${String(evidence._id)}.${extension}`;
  const stored = await RefundEvidence.findById(evidence._id).select('+imageBytes').exec();
  if (!stored) throw orderNotFound();
  if (stored.imageBytes != null) {
    if (stored.imageBytes.length !== evidence.sizeBytes) throw orderNotFound();
    return { contentType: evidence.contentType, bytes: stored.imageBytes, downloadName };
  }
  const dir = await directory();
  try {
    return {
      contentType: evidence.contentType,
      bytes: await readPrivateImageFile(dir, evidence.storageKey, evidence.sizeBytes, MAX_BYTES),
      downloadName,
    };
  } catch {
    throw orderNotFound();
  }
}

export async function cleanupExpiredRefundEvidence(now = new Date()): Promise<void> {
  if (!Number.isFinite(now.getTime())) throw orderInvalid('Thời điểm dọn chứng từ không hợp lệ.');
  assertOrderTransactionReady();
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const stale = await RefundEvidence.find({
    paymentEventId: null,
    storageState: { $in: ['READY', 'WRITING', 'DELETING'] },
    createdAt: { $lt: cutoff },
  })
    .select('_id storageKey')
    .limit(100)
    .lean()
    .exec();
  for (const entry of stale) {
    const claimed = await RefundEvidence.findOneAndUpdate(
      {
        _id: entry._id,
        paymentEventId: null,
        storageState: { $in: ['READY', 'WRITING', 'DELETING'] },
        createdAt: { $lt: cutoff },
      },
      { $set: { storageState: 'DELETING' } },
      { returnDocument: 'after' },
    )
      .lean()
      .exec();
    if (!claimed) continue;
    try {
      if (await RefundEvidence.exists({ _id: claimed._id, imageBytes: { $exists: false } })) {
        await unlinkPrivateImageFile(await directory(), claimed.storageKey);
      }
    } catch {
      continue;
    }
    await RefundEvidence.deleteOne({
      _id: claimed._id,
      paymentEventId: null,
      storageState: 'DELETING',
    }).exec();
  }
}

export async function assertRefundEvidenceTarget(kind: TargetKind, targetId: string, adminId: string) {
  return targetInfo(kind, targetId, adminId);
}
