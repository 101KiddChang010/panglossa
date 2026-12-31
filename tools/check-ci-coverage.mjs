// Fails CI when it would pass without checking anything.
//
// `nx run-many` exits 0 when it finds no tasks, so an app that Nx can't see, or
// that has no CI targets, would otherwise go green without being checked.
//
// Usage: node tools/check-ci-coverage.mjs <target>...
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ciTargets = process.argv.slice(2);
if (ciTargets.length === 0) {
  console.error('Usage: node tools/check-ci-coverage.mjs <target>...');
  process.exit(1);
}

// Every folder in apps/ or packages/ that has a committed or staged file.
const folders = new Set(
  execFileSync('git', ['ls-files', '-z', 'apps', 'packages'], {
    encoding: 'utf8',
  })
    .split('\0')
    .map((file) => file.split('/'))
    .filter((parts) => parts.length > 2)
    .map((parts) => parts.slice(0, 2).join('/')),
);

const projects = readNxProjects();

if (folders.size === 0 && projects.length === 0) {
  console.log(
    '::notice::No apps or packages exist yet, so CI has nothing to check.',
  );
  process.exit(0);
}

const problems = [];
for (const folder of folders) {
  const found = projects.some(
    ({ root }) => root === folder || root.startsWith(`${folder}/`),
  );
  if (!found) {
    problems.push(
      `${folder} is not an Nx project. Give it a package.json and check that pnpm-workspace.yaml covers it.`,
    );
  }
}
for (const { name, targets } of projects) {
  if (!ciTargets.some((target) => targets.includes(target))) {
    problems.push(
      `${name} has none of the targets CI runs (${ciTargets.join(', ')}), so nothing would check it.`,
    );
  }
}

for (const problem of problems) console.error(`::error::${problem}`);
if (problems.length > 0) process.exit(1);
console.log(`CI has tasks to run for all ${projects.length} project(s).`);

function readNxProjects() {
  const dir = mkdtempSync(join(tmpdir(), 'nx-graph-'));
  try {
    const file = join(dir, 'graph.json');
    execFileSync('pnpm', ['nx', 'graph', `--file=${file}`], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const { nodes } = JSON.parse(readFileSync(file, 'utf8')).graph;
    return Object.values(nodes).map(({ name, data }) => ({
      name,
      root: data.root,
      targets: Object.keys(data.targets ?? {}),
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
