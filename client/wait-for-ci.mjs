import { setTimeout as sleep } from 'node:timers/promises';

// Only Git deployments of production need the CI gate. Local builds and PR previews stay independent.
const { VERCEL_ENV, VERCEL_GIT_COMMIT_SHA: sha, VERCEL_GIT_REPO_SLUG: repo,
  VERCEL_GIT_REPO_OWNER: owner } = process.env;
if (VERCEL_ENV === 'production' && sha) {
  const api = `https://api.github.com/repos/${owner}/${repo}/actions`;
  async function read(path) {
    const res = await fetch(api + path, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`GitHub Actions: HTTP ${res.status}`);
    return res.json();
  }
  async function waitForCI() {
    let run;
    for (let i = 0; i < 30; i++) {
      if (!run) {
        const runs = await read(`/workflows/ci-cd.yml/runs?branch=main&event=push&head_sha=${sha}&per_page=1`);
        run = runs.workflow_runs[0];
      }
      if (run) {
        const { jobs } = await read(`/runs/${run.id}/jobs`);
        const ci = jobs.find(job => job.name === 'Build and test');
        console.log(run.html_url, ci?.conclusion ?? ci?.status);
        if (ci?.conclusion === 'success') return;
        if (ci?.conclusion || run.status === 'completed') throw new Error('CI did not pass');
      }
      await sleep(20000);
    }
    throw new Error('Timed out waiting for CI');
  }
  await waitForCI();
}
