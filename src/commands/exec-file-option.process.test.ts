import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sourceUrl } from '../test-utils.js';

/** `exec -f <file>` is the same as giving the script file as the argument, through the real command. */

const MINI_CLI = `
globalThis.__PKG_VERSION__ = 'test';
const { Command } = await import(${JSON.stringify(sourceUrl('node_modules/commander/esm.mjs'))});
const { createExecCommand, createSandboxWorkerCommand } = await import(${JSON.stringify(sourceUrl('src/commands/exec.ts'))});
const program = new Command().name('mcpkit');
program.addCommand(createExecCommand());
// exec runs the script in a child that starts this CLI again with this hidden command.
program.addCommand(createSandboxWorkerCommand(), { hidden: true });
program.parse();
`;

interface Outcome { code: number | null; stdout: string; stderr: string }

describe('exec --file', () => {
  const originalHome = process.env.HOME;
  let homeDir = '';

  function cli(...args: string[]): Promise<Outcome> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', 'tsx', join(homeDir, 'mini-cli.mjs'), 'exec', ...args], {
        cwd: process.cwd(),
        env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.once('error', reject);
      child.once('close', (code) => resolve({ code, stdout, stderr }));
    });
  }

  beforeAll(async () => {
    homeDir = await mkdtemp(join(tmpdir(), 'mcpkit-exec-file-'));
    process.env.HOME = homeDir;
    await writeFile(join(homeDir, 'mini-cli.mjs'), MINI_CLI, 'utf-8');
    await writeFile(join(homeDir, 'script.js'), 'return 40 + 2', 'utf-8');
  });

  afterAll(async () => {
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    await rm(homeDir, { recursive: true, force: true });
  });

  it('runs the script given with -f', async () => {
    const outcome = await cli('-f', join(homeDir, 'script.js'));
    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toMatchObject({ ok: true, result: 42 });
  }, 30_000);

  it('runs the script given as the argument, as before', async () => {
    const outcome = await cli(join(homeDir, 'script.js'));
    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toMatchObject({ ok: true, result: 42 });
  }, 30_000);

  it('is a usage error to give the file both ways', async () => {
    const script = join(homeDir, 'script.js');
    const outcome = await cli('-f', script, script);
    expect(outcome.code).toBe(2);
    expect(outcome.stdout).toBe('');
    expect(outcome.stderr).toContain('give the script file once');
  }, 30_000);
});
