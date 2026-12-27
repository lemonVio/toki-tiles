// Earlier layout and size comparisons remain archived in docs/previews.
// The current dashboard now uses the shipping app bundle and synthetic usage.
import {execFileSync} from 'node:child_process';
execFileSync(process.execPath,['ui/build.mjs'],{stdio:'inherit'});
await import('./study/demo.mjs');
