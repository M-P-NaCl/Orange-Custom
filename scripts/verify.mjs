// One entry point; planning can be tested without executing checks.
import { main } from './verify/run.mjs';
main().catch(error => { console.error(error.stack ?? error); process.exitCode = 1; });
