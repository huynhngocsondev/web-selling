import { basename, dirname, resolve, sep } from 'node:path';

export type CostIndexMode = 'DRY_RUN' | 'APPLY' | 'ROLLBACK' | 'DISABLED';

export interface CostIndexTarget {
  mode: CostIndexMode;
  uri: string;
  databaseName: string;
  manifestPath?: string;
}

function backupRoot(): string {
  const parent = process.env.LOCALAPPDATA;
  return resolve(
    parent && parent.trim() ? parent : resolve(process.env.HOME ?? '.', 'AppData', 'Local'),
    'Webselling',
    'Backups',
  );
}

function isUnderBackupRoot(value: string): boolean {
  const root = backupRoot();
  const target = resolve(value);
  return (target === root || target.startsWith(root + sep)) && basename(target) === 'apply-manifest.json';
}

/** Guards the index-only cutover. No mode falls back to MONGODB_URI. */
export function resolveCostIndexTarget(input: {
  uri?: string;
  nodeEnv?: string;
  args: string[];
  applyFlag?: string;
  rollbackFlag?: string;
}): CostIndexTarget {
  const uri = input.uri?.trim() ?? '';
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('Set a valid COST_CUTOVER_MONGODB_URI.');
  }
  if (
    parsed.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname.toLowerCase()) ||
    parsed.port !== '27017' ||
    parsed.searchParams.get('replicaSet') !== 'rs0' ||
    parsed.username ||
    parsed.password ||
    parsed.searchParams.has('authSource')
  ) {
    throw new Error('Index cutover requires an unauthenticated loopback rs0 URI on port 27017.');
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (input.nodeEnv !== 'development' || databaseName !== 'furniture_dev') {
    throw new Error('Index cutover is limited to NODE_ENV=development and furniture_dev.');
  }

  const [first, second, ...rest] = input.args;
  if (first === '--dry-run' && !second && rest.length === 0) {
    return { mode: 'DRY_RUN', uri, databaseName };
  }
  if (first === '--apply' && !second && rest.length === 0) {
    return input.applyFlag === 'YES'
      ? { mode: 'APPLY', uri, databaseName }
      : { mode: 'DISABLED', uri, databaseName };
  }
  if (first === '--rollback' && typeof second === 'string' && rest.length === 0) {
    const manifestPath = resolve(second);
    if (!isUnderBackupRoot(manifestPath))
      throw new Error('Rollback manifest must be an apply-manifest.json under the local backup root.');
    return input.rollbackFlag === 'YES'
      ? { mode: 'ROLLBACK', uri, databaseName, manifestPath }
      : { mode: 'DISABLED', uri, databaseName, manifestPath };
  }
  throw new Error('Usage: --dry-run | --apply | --rollback <apply-manifest.json>.');
}

export function backupDirectoryForNow(now = new Date()): string {
  return resolve(backupRoot(), `cost-index-cutover-${now.toISOString().replace(/[:.]/g, '-')}`);
}

export function indexManifestDirectory(manifestPath: string): string {
  return dirname(resolve(manifestPath));
}
