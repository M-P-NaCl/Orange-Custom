import { prepareTools } from './common.mjs';
prepareTools({ emulator: process.argv.includes('--emulator') });
console.log('Android toolchain ready.');
