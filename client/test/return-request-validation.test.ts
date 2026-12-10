import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  validateReturnSubmission,
  type ReturnSubmissionLine,
} from '../src/orders/return-request-validation.js';

const validWithoutPhoto: ReturnSubmissionLine = {
  description: 'Sản phẩm bị lỗi ở phần chân bàn.',
  explanation: 'Ảnh chưa thể hiện rõ vị trí bị lỏng.',
  visibleDefect: false,
  evidenceIds: [],
};

test('requires a description and explanation when no evidence photo is attached', () => {
  assert.match(validateReturnSubmission([{ ...validWithoutPhoto, description: '' }]) ?? '', /mô tả vấn đề/u);
  assert.match(
    validateReturnSubmission([{ ...validWithoutPhoto, explanation: '  ' }]) ?? '',
    /giải thích vấn đề/u,
  );
});

test('a defect marked visible requires an uploaded photo before submission', () => {
  assert.match(
    validateReturnSubmission([{ ...validWithoutPhoto, visibleDefect: true }]) ?? '',
    /tải ảnh minh chứng/u,
  );
});

test('an uploaded photo allows explanation to remain optional unless needed by the customer', () => {
  assert.equal(
    validateReturnSubmission([{ ...validWithoutPhoto, explanation: '', evidenceIds: ['evidence-id'] }]),
    null,
  );
});

test('every selected line is validated and whitespace does not satisfy required text', () => {
  assert.match(
    validateReturnSubmission([validWithoutPhoto, { ...validWithoutPhoto, explanation: ' \n ' }]) ?? '',
    /giải thích vấn đề/u,
  );
});
