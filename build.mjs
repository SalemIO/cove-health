import {copyFile, cp, mkdir, rm} from 'node:fs/promises';
import {build} from 'esbuild';

// The public directory contains only the browser application.
await rm('dist',{recursive:true,force:true});
await mkdir('dist');
await mkdir('.generated/functions',{recursive:true});
await copyFile('activity.mjs','.generated/functions/activity.mjs');
for (const file of ['index.html','manifest.webmanifest','data.js','style.css','icons.js','auth.css']) {
  await copyFile(file,'dist/'+file);
}
await cp('assets','dist/assets',{recursive:true,filter:file=>!file.endsWith('layla.jpg')&&!file.endsWith('.md')});
await build({entryPoints:['app.js'],bundle:true,format:'iife',target:['safari16','chrome105','firefox108'],minify:true,outfile:'dist/app.js'});
