import { setTimeout as sleep } from 'node:timers/promises';

// Only production Git builds need the CI result. Preview builds run independently.
const { VERCEL_ENV, VERCEL_GIT_COMMIT_SHA: sha } = process.env;
if (VERCEL_ENV === 'production' && sha) {
  const api = 'https://api.github.com/repos/huynhngocsondev/web-selling/actions';
  const query = new URLSearchParams({ branch: 'main', event: 'push', head_sha: sha, per_page: '1' });
  const url = `${api}/workflows/ci-cd.yml/runs?${query}`;
  for (let attempt = 0; ; attempt++) {
    if (attempt === 30) throw new Error('Timed out waiting for CI on main');
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`GitHub Actions returned HTTP ${response.status}`);
    const [run] = (await response.json()).workflow_runs;
    if (run?.head_sha === sha && run.status === 'completed') {
      if (run.conclusion !== 'success') throw new Error(`CI failed: ${run.html_url}`);
      console.log('CI passed', run.html_url);
      break;
    }
    await sleep(20000);
  }
}
