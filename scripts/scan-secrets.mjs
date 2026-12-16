import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';

const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
const git = (...args) => execFileSync('git', args, options).trimEnd();
const binary = process.env.GITLEAKS_BIN || 'gitleaks';
const version = execFileSync(binary, ['version'], options).trim();
const strict = process.argv.includes('--strict');

// Keep historical browser artifacts visible. Never classify a new commit or a working file as reviewed.
const profileCommits = new Set([
  '50247e0403667565521ab7e92adbc6af15b98a58',
  '60dbe5e4e7a8b6128b57837f527667740b2fdb95',
  'ce874d77266aaa40f8603a5c60ef51452b0c28bb',
  'f80fa9db1ce966a0f27d048355184643c4dea5a2',
]);
const profileLocations = new Set([
  'Default/Preferences:1:1902',
  'Default/Preferences:1:7099',
  ...[813, 4952, 6808, 9221, 9312, 9887, 10221].map((column) => `Default/Secure Preferences:1:${column}`),
  'Local State:1:689',
  'Default/Cache/Cache_Data/f_000001:944:8',
]);

function isHistoricalProfile(row) {
  const prefix = 'client/.headless-profile/';
  return (
    row.rule === 'generic-api-key' &&
    profileCommits.has(row.commit) &&
    row.file.startsWith(prefix) &&
    profileLocations.has(`${row.file.slice(prefix.length)}:${row.line}:${row.column}`)
  );
}

function scan(mode, root, extra = []) {
  const result = spawnSync(
    binary,
    [
      mode,
      '--no-banner',
      '--config',
      '.github/gitleaks-ci.toml',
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
  // Never print matches, secrets, commit messages, or authors.
  return rows.map(({ RuleID, File, StartLine, StartColumn, Commit }) => ({
    rule: RuleID,
    file: (isAbsolute(File) ? relative(root, File) : File).replaceAll('\\', '/'),
    line: StartLine,
    column: StartColumn,
    commit: Commit || undefined,
  }));
}

const allHistory = scan('git', '.', ['--log-opts=--all --full-history']);
const history = allHistory.filter((row) => !isHistoricalProfile(row));
const historicalProfile = allHistory.filter(isHistoricalProfile);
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
  if (current.length || history.length || (strict && historicalProfile.length)) process.exitCode = 1;
  console.log(
    JSON.stringify({ version, head, commits, copied, strict, history, current, historicalProfile }, null, 2),
  );
} finally {
  rmSync(snapshot, { recursive: true, force: true });
}
