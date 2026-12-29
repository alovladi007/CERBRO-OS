#!/usr/bin/env node
import { pathToFileURL } from 'node:url';

// Fail closed even on an unreadable local method lock. Errors can include paths,
// arbitrary method names or database credentials. Never forward their messages.
export async function run(argv, env, connect) {
  try {
    if (argv.length && !(argv.length === 1 && argv[0] === '--require-drained')) throw Error();
    const { replayReadiness } = await import('../server/replay-readiness.mjs');
    const report = await replayReadiness({
      databaseUrl:env.REPLAY_CHECK_DATABASE_URL, methodList:env.REPLAY_METHODS, requireDrained:argv.length === 1,
    }, connect);
    return { exitCode:report.ok ? 0 : 2, report };
  } catch {
    return { exitCode:1, report:{ schema:'cerebro-replay-readiness-v1', ok:false, status:'check-unavailable' } };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { exitCode, report } = await run(process.argv.slice(2), process.env);
  console.log(JSON.stringify(report));
  process.exitCode = exitCode;
}
