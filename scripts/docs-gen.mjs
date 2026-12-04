// npm run docs:gen — rewrite the generated tables in docs/GDD.md from src/data/*.json, then check the whole document
// against the data. The generator lives in tests/helpers/gdd-tables.ts and runs under Vitest (which compiles the
// TypeScript data loaders), so this script only sets UPDATE_GDD and runs the consistency test.
import { spawnSync } from 'node:child_process';

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const r = spawnSync(npx, ['vitest', 'run', 'tests/gdd-consistency.test.ts'], {
  stdio: 'inherit',
  env: { ...process.env, UPDATE_GDD: '1' },
  shell: process.platform === 'win32',
});
process.exit(r.status ?? 1);
