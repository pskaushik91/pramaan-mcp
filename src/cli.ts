/**
 * The `pramaan-mcp` command: serves MCP over stdio. Nothing but MCP messages goes to stdout; diagnostics go to
 * stderr and never include values, headers or file contents (SPEC §11.3). With a command (`compare`, `compare-batch`) it
 * makes one comparison run and exits with the verdict (SPEC §9.5, src/cli-run.ts).
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { ConfigError, parseConfig } from './config';
import { infoOf, isCommandLine, runCommandLine } from './cli-run';
import { createServer } from './server';
import { defaultExecutor, isRunWorker, runWorkerMain } from './worker';

if (isRunWorker) {
  // Started by the server to run one comparison in a thread of its own (src/worker.ts).
  void runWorkerMain();
} else {
  const argv = process.argv.slice(2);
  const info = infoOf(argv);
  if (info !== null) {
    process.stdout.write(info);
  } else if (isCommandLine(argv)) {
    // `pramaan-mcp compare` and `pramaan-mcp compare-batch` (SPEC §9.5): a run with no agent; the exit code is the verdict.
    void runCommandLine(
      argv,
      { stdout: (text) => process.stdout.write(text), stderr: (text) => process.stderr.write(text), cwd: process.cwd(), env: process.env },
      defaultExecutor,
    ).then((code) => {
      process.exitCode = code;
    });
  } else {
    main();
  }
}

function main(): void {
  let config;
  try {
    config = parseConfig(process.argv.slice(2), process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`pramaan-mcp: ${error.message}\n`);
      process.exit(2);
    }
    throw error;
  }

  serveStdio(() => createServer({ config }), {
    onerror: (error) => {
      process.stderr.write(`pramaan-mcp: ${error.name}\n`);
    },
  });
}
