import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const environmentPath = resolve(serverDirectory, '.env');
const examplePath = resolve(serverDirectory, '.env.example');

function hasEnoughEntropy(secret: string | undefined): secret is string {
  return Boolean(secret && Buffer.byteLength(secret, 'utf8') >= 32);
}

function replaceValue(contents: string, key: string, value: string): string {
  const lineEnding = contents.includes('\r\n') ? '\r\n' : '\n';
  const lines = contents.split(/\r?\n/);
  const assignment = new RegExp(`^\\s*${key}\\s*=`, 'i');
  const positions = lines.flatMap((line, index) => (assignment.test(line) ? [index] : []));

  if (positions.length > 1) {
    throw new Error(`Found duplicate ${key} entries in server/.env; remove duplicates before setup.`);
  }

  if (positions.length === 1) {
    lines[positions[0]] = `${key}=${value}`;
  } else {
    lines.push(`${key}=${value}`);
  }

  return lines.join(lineEnding).replace(new RegExp(`${lineEnding}+$`), '') + lineEnding;
}

async function main(): Promise<void> {
  let contents: string;
  try {
    contents = await readFile(environmentPath, 'utf8');
  } catch (error) {
    if (!isMissingFile(error)) throw error;
    contents = await readFile(examplePath, 'utf8');
  }

  const current = dotenv.parse(contents);
  let signingSecret = current.SESSION_SECRET;
  let encryptionSecret = current.SESSION_STORE_ENCRYPTION_KEY;

  if (!hasEnoughEntropy(signingSecret)) {
    signingSecret = randomBytes(32).toString('base64');
  }
  if (!hasEnoughEntropy(encryptionSecret) || encryptionSecret === signingSecret) {
    encryptionSecret = randomBytes(32).toString('base64');
  }

  contents = replaceValue(contents, 'SESSION_SECRET', signingSecret);
  contents = replaceValue(contents, 'SESSION_STORE_ENCRYPTION_KEY', encryptionSecret);
  await writeFile(environmentPath, contents, { encoding: 'utf8' });
  console.log('Distinct session secrets are configured in server/.env. Restart the backend to load them.');
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not configure session secrets.');
  process.exitCode = 1;
});
