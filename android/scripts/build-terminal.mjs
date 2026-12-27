import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';

const require=createRequire(import.meta.url);
const xterm=require.resolve('@xterm/xterm');
const addon=require.resolve('@xterm/addon-fit');
const root=new URL('../',import.meta.url);
const [css,core,fit,bridge]=await Promise.all([
  readFile(resolve(dirname(xterm),'../css/xterm.css'),'utf8'),readFile(xterm,'utf8'),readFile(addon,'utf8'),readFile(new URL('src/features/terminal/web/bridge.js',root),'utf8'),
]);
const js=content=>content.replace(/<\/script/gi,'<\\/script');
const html=`<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">\n<style>${css}\nhtml,body,#terminal{margin:0;width:100%;height:100%;overflow:hidden;background:#152017}#terminal{padding:5px;box-sizing:border-box}</style></head><body><div id="terminal" role="region" aria-label="Projektový terminál"></div><script>${js(core)}\n;${js(fit)}\n;${js(bridge)}</script></body></html>`;
await writeFile(new URL('src/features/terminal/terminal-html.generated.ts',root),`/* Generated from pinned xterm assets; do not edit. */\nexport default ${JSON.stringify(html)};\n`);
