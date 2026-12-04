import { startGameService } from './service';
// The native service owns the process and the only embedded Node instance.
try {
  const service = await startGameService({ platform: 'android', root: process.argv[2], dataDir: process.argv[3], onQuit: () => {} });
  console.log('ORANGE_READY ' + service.address);
} catch (error) { console.error('ORANGE_START_FAILED', error); process.exitCode = 1; }
