import {copyFile, cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {build} from 'esbuild';

// The public directory contains only the browser application.
await rm('dist',{recursive:true,force:true});
await mkdir('dist');
await mkdir('.generated/functions',{recursive:true});
await copyFile('activity.mjs','.generated/functions/activity.mjs');
await copyFile('signup-code.mjs','.generated/functions/signup-code.mjs');
for (const file of ['manifest.webmanifest','data.js','style.css','icons.js','auth.css']) {
  await copyFile(file,'dist/'+file);
}
// Only the three reviewed app scripts should run alongside account credentials.
// The HTTP policy separately requires the current origin, including on previews.
const {URL: site, DEPLOY_URL, DEPLOY_PRIME_URL} = process.env;
const origins = new Set([site, DEPLOY_URL, DEPLOY_PRIME_URL].filter(Boolean).map(url=>new URL(url).origin));
let html = await readFile('index.html','utf8');
if (origins.size) {
  const scripts = [...origins].flatMap(origin=>['icons.js','data.js','app.js'].map(file=>origin+'/'+file));
  const policy = '<meta http-equiv="Content-Security-Policy" content="script-src '+scripts.join(' ')+'">';
  html = html.replace('<head>', '<head>\n'+policy);
}
await writeFile('dist/index.html',html);
await cp('assets','dist/assets',{recursive:true,filter:file=>!file.endsWith('layla.jpg')&&!file.endsWith('.md')});
await build({entryPoints:['app.js'],bundle:true,format:'iife',target:['safari16','chrome105','firefox108'],minify:true,outfile:'dist/app.js'});
