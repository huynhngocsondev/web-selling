import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';

const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
const git = (...args) => execFileSync('git', args, options).trimEnd();
const binary = process.env.GITLEAKS_BIN || 'gitleaks';
const version = execFileSync(binary, ['version'], options).trim();

function scan(mode, root, extra = []) {
  const result = spawnSync(
    binary,
    [
      mode,
      '--no-banner',
      '--redact=100',
      '--exit-code=42',
      '--report-format=json',
      '--report-path=-',
      ...extra,
      root,
    ],
    options,
  );
  if (result.error || ![0, 42].includes(result.status)) {
    throw new Error(`Gitleaks ${mode} failed (exit ${result.status})`);
  }
  const rows = JSON.parse(result.stdout);
  if (!Array.isArray(rows) || rows.length > 0 !== (result.status === 42)) {
    throw new Error('Invalid Gitleaks report');
  }
  if (rows.length) process.exitCode = 1;
  // Never print matches, secrets, commit messages, or authors.
  return rows.map(({ RuleID, File, StartLine, Commit }) => ({
    rule: RuleID,
    file: (isAbsolute(File) ? relative(root, File) : File).replaceAll('\\', '/'),
    line: StartLine,
    commit: Commit || undefined,
  }));
}

const history = scan('git', '.', ['--log-opts=--all --full-history']);
const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean);
const snapshot = mkdtempSync(join(tmpdir(), 'webselling-scan-'));
try {
  let copied = 0;
  for (const file of files) {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile()) continue;
    const target = join(snapshot, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(file, target);
    copied++;
  }
  const current = scan('dir', snapshot);
  const head = git('rev-parse', 'HEAD');
  const commits = Number(git('rev-list', '--count', '--all'));
  console.log(JSON.stringify({ version, head, commits, copied, history, current }, null, 2));
} finally {
  rmSync(snapshot, { recursive: true, force: true });
}
