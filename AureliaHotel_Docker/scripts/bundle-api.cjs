'use strict';
const path=require('node:path');
const esbuild=require('esbuild');
const root=path.resolve(__dirname,'..');
esbuild.build({
 absWorkingDir:root,
 entryPoints:['server/function-entry.mjs'],
 outfile:'netlify/functions/api.mjs',
 bundle:true,
 packages:'bundle',
 platform:'node',
 format:'esm',
 target:'node22',
 banner:{js:'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);'},
 legalComments:'eof',
 minify:true,
 logLevel:'info'
}).catch(()=>{process.exitCode=1});
