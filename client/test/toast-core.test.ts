import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createToastId,
  dequeueToast,
  enqueueToast,
  markToastExiting,
  normalizeToastInput,
  remainingMs,
  TOAST_DURATION_MS,
  TOAST_EXIT_MS,
  TOAST_MAX_VISIBLE,
  type ToastItemData,
  type ToastState,
  type ToastVariant,
} from '../src/components/toast-core';

function item(id: string, variant: ToastVariant = 'info'): ToastItemData {
  return { id, variant, title: `Tiêu đề ${id}`, message: `Nội dung ${id}`, phase: 'enter' };
}

function emptyState(): ToastState {
  return { visible: [], queued: [] };
}

test('mỗi trạng thái có thời gian tự đóng riêng', () => {
  assert.deepEqual(TOAST_DURATION_MS, {
    success: 3000,
    info: 4000,
    warning: 5000,
    error: 6000,
  });
  assert.equal(TOAST_EXIT_MS, 400);
});

test('API gọi theo vị trí hoặc đối tượng cùng cho ra một input', () => {
  assert.deepEqual(normalizeToastInput('Thành công', 'Đã lưu.'), {
    title: 'Thành công',
    message: 'Đã lưu.',
  });
  assert.deepEqual(normalizeToastInput({ title: 'Cảnh báo', message: 'Kiểm tra lại.' }, 'bị bỏ qua'), {
    title: 'Cảnh báo',
    message: 'Kiểm tra lại.',
  });
});

test('toast mới đứng đầu và tạo id riêng', () => {
  const first = enqueueToast(emptyState(), item(createToastId(1)));
  const second = enqueueToast(first, item(createToastId(2)));
  assert.deepEqual(
    second.visible.map((entry) => entry.id),
    ['toast-2', 'toast-1'],
  );
  assert.notEqual(createToastId(1), createToastId(2));
});

test('vượt giới hạn 5 thì đưa vào hàng đợi, không chồng lấn', () => {
  let state = emptyState();
  for (let index = 1; index <= 8; index += 1) {
    state = enqueueToast(state, item(createToastId(index)));
  }
  assert.equal(state.visible.length, TOAST_MAX_VISIBLE);
  assert.deepEqual(
    state.visible.map((entry) => entry.id),
    ['toast-8', 'toast-7', 'toast-6', 'toast-5', 'toast-4'],
  );
  assert.deepEqual(
    state.queued.map((entry) => entry.id),
    ['toast-3', 'toast-2', 'toast-1'],
  );
});

test('khi một toast rời DOM, toast chờ cũ nhất được đưa vào viewport', () => {
  let state = emptyState();
  for (let index = 1; index <= 7; index += 1) {
    state = enqueueToast(state, item(createToastId(index)));
  }
  state = dequeueToast(state, 'toast-4');
  assert.deepEqual(
    state.visible.map((entry) => entry.id),
    ['toast-7', 'toast-6', 'toast-5', 'toast-3', 'toast-2'],
  );
  assert.deepEqual(
    state.queued.map((entry) => entry.id),
    ['toast-1'],
  );
});

test('xóa toast đang chờ không làm thay đổi danh sách hiển thị', () => {
  let state = emptyState();
  for (let index = 1; index <= 6; index += 1) {
    state = enqueueToast(state, item(createToastId(index)));
  }
  state = dequeueToast(state, 'toast-1');
  assert.deepEqual(
    state.queued.map((entry) => entry.id),
    [],
  );
  assert.deepEqual(
    state.visible.map((entry) => entry.id),
    ['toast-6', 'toast-5', 'toast-4', 'toast-3', 'toast-2'],
  );
});

test('chỉ toast được đóng mới chuyển sang phase exit', () => {
  const state = enqueueToast(enqueueToast(emptyState(), item('a')), item('b'));
  const exiting = markToastExiting(state, 'a');
  assert.equal(exiting.visible.find((entry) => entry.id === 'a')?.phase, 'exit');
  assert.equal(exiting.visible.find((entry) => entry.id === 'b')?.phase, 'enter');
  assert.equal(state.visible[1].phase, 'enter');
});

test('tạm dừng khi tương tác giữ lại đúng thời gian còn lại', () => {
  assert.equal(remainingMs(1000, 5000, 2500), 3500);
  assert.equal(remainingMs(1000, 3000, 9000), 0);
  assert.equal(remainingMs(1000, 3000, 500), 3000);
});
