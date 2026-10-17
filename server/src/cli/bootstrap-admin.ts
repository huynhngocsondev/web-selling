import { stdin, stdout } from 'node:process';
import readline from 'node:readline';
import { createInterface } from 'node:readline/promises';
import { closeDatabaseConnection, startDatabaseConnection } from '../database.js';
import { initializeAuthIndexes } from '../auth/readiness.js';
import { bootstrapInitialAdmin, hasInitialAdmin } from '../auth/bootstrap-service.js';

async function promptForHiddenPassword(): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('Bootstrap ADMIN cần terminal tương tác để nhập mật khẩu ẩn.');
  }

  const previousRawMode = stdin.isRaw;
  const previousPaused = stdin.isPaused();
  readline.emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.resume();
  stdout.write('Mật khẩu ADMIN (ký tự không hiển thị): ');

  try {
    return await new Promise<string>((resolve, reject) => {
      let password = '';
      const onKeypress = (character: string, key: readline.Key) => {
        if (key.ctrl && key.name === 'c') {
          stdout.write('\n');
          cleanup();
          reject(new Error('Đã hủy bootstrap ADMIN.'));
          return;
        }
        if (key.name === 'return' || key.name === 'enter') {
          stdout.write('\n');
          cleanup();
          resolve(password);
          return;
        }
        if (key.name === 'backspace') {
          password = Array.from(password).slice(0, -1).join('');
          return;
        }
        if (!key.ctrl && !key.meta && character) password += character;
      };
      const cleanup = () => stdin.off('keypress', onKeypress);
      stdin.on('keypress', onKeypress);
    });
  } finally {
    stdin.setRawMode(previousRawMode);
    if (previousPaused) stdin.pause();
  }
}

async function main(): Promise<void> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('Bootstrap ADMIN cần terminal tương tác để nhập mật khẩu ẩn.');
  }

  if (!await startDatabaseConnection()) {
    throw new Error('Không kết nối được MongoDB; chưa thể bootstrap ADMIN.');
  }

  try {
    if (!await initializeAuthIndexes()) {
      throw new Error('Chưa khởi tạo được index tài khoản; chưa thể bootstrap ADMIN.');
    }
    if (await hasInitialAdmin()) {
      console.log('Bootstrap ADMIN đã được sử dụng.');
      return;
    }

    const prompts = createInterface({ input: stdin, output: stdout });
    let email: string;
    let displayName: string;
    try {
      email = await prompts.question('Email ADMIN: ');
      displayName = await prompts.question('Tên hiển thị: ');
    } finally {
      prompts.close();
    }
    const password = await promptForHiddenPassword();
    const result = await bootstrapInitialAdmin({ email, displayName, password });
    console.log(result === 'created'
      ? 'Đã tạo ADMIN đầu tiên.'
      : 'Bootstrap ADMIN đã được sử dụng.');
  } finally {
    await closeDatabaseConnection();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Bootstrap ADMIN thất bại.');
  process.exitCode = 1;
});
