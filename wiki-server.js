#!/usr/bin/env node
// Romanticism local wiki helper. Uses only Node's built-in modules.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = __dirname;
const DOCS = path.join(ROOT, 'documents');
const PORT = Number(process.env.WIKI_PORT || 4179);
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.md':'text/markdown; charset=utf-8','.png':'image/png','.svg':'image/svg+xml'};
function send(res, code, data, type='application/json; charset=utf-8') { res.writeHead(code, {'Content-Type':type,'Cache-Control':'no-store','Access-Control-Allow-Origin':'http://127.0.0.1:4179','Access-Control-Allow-Methods':'GET,POST,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type'}); res.end(typeof data==='string'?data:JSON.stringify(data)); }
function safeId(v){ return /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(v||'')); }
function hash(pw){ return crypto.createHash('sha256').update(String(pw)).digest('hex'); }
function parseFile(file){ const raw=fs.readFileSync(file,'utf8'); const m=raw.match(/^<!-- WIKI_META\s*\n([\s\S]*?)\n-->(?:\r?\n)?/); if(!m) return null; try { const meta=JSON.parse(m[1]); return {...meta,body:raw.slice(m[0].length)}; } catch { return null; } }
function serialize(d){ const meta={id:d.id,title:d.title,category:d.category,date:d.date,classification:d.classification,locked:!!d.locked,passwordHash:d.passwordHash||'',hint:d.hint||''}; return '<!-- WIKI_META\n'+JSON.stringify(meta,null,2)+'\n-->\n'+(d.body||''); }
function allDocs(){ return fs.readdirSync(DOCS).filter(f=>f.endsWith('.md')).map(f=>parseFile(path.join(DOCS,f))).filter(Boolean).sort((a,b)=>(b.date||'').localeCompare(a.date||'')); }
function publicDoc(d){ const {passwordHash,...rest}=d; return {...rest, passwordHash:d.locked?d.passwordHash:''}; }
async function body(req){ let s=''; for await(const c of req) { s+=c; if(s.length>2e6) throw Error('Request too large'); } return s?JSON.parse(s):{}; }
const server=http.createServer(async(req,res)=>{
 if(req.method==='OPTIONS') return send(res,204,'');
 const u=new URL(req.url,'http://127.0.0.1:'+PORT);
 try {
  if(u.pathname==='/api/docs' && req.method==='GET') return send(res,200,allDocs().map(d=>({...publicDoc(d),passwordHash:undefined})));
  if(u.pathname==='/api/doc' && req.method==='POST'){
   const d=await body(req); if(!safeId(d.id)||!String(d.title||'').trim()) return send(res,400,{error:'A valid ID and title are required.'});
   const file=path.join(DOCS,d.id+'.md'); const existing=fs.existsSync(file)?parseFile(file):null;
   let passwordHash='';
   if(d.locked){ if(d.password) passwordHash=hash(d.password); else if(existing && existing.locked) passwordHash=existing.passwordHash; else return send(res,400,{error:'Set a password for a locked document.'}); }
   const clean={id:d.id,title:String(d.title).trim(),category:String(d.category||'GENERAL').trim(),date:String(d.date||new Date().toISOString().slice(0,10)),classification:String(d.classification||'LEVEL 2 · RESTRICTED').trim(),locked:!!d.locked,passwordHash,hint:String(d.hint||''),body:String(d.body||'')};
   fs.writeFileSync(file,serialize(clean),'utf8'); return send(res,200,{ok:true,document:publicDoc(clean)});
  }
  const verify=u.pathname.match(/^\/api\/unlock\/([a-z0-9-]+)$/);
  if(verify && req.method==='POST') { const id=verify[1]; const d=parseFile(path.join(DOCS,id+'.md')); if(!d) return send(res,404,{error:'Document not found.'}); const x=await body(req); return send(res,200,{ok:!!d.locked && hash(x.password||'')===d.passwordHash}); }
  const del=u.pathname.match(/^\/api\/doc\/([a-z0-9-]+)$/);
  if(del && req.method==='DELETE') { if(!safeId(del[1])) return send(res,400,{error:'Invalid ID.'}); const f=path.join(DOCS,del[1]+'.md'); if(!fs.existsSync(f)) return send(res,404,{error:'Not found.'}); fs.unlinkSync(f); return send(res,200,{ok:true}); }
  if(u.pathname==='/api/export' && req.method==='POST') { const data=allDocs().map(publicDoc); fs.writeFileSync(path.join(ROOT,'documents.json'),JSON.stringify(data,null,2),'utf8'); return send(res,200,{ok:true,count:data.length,file:'documents.json'}); }
  if(u.pathname.startsWith('/api/')) return send(res,404,{error:'Unknown API endpoint.'});
  let rel=decodeURIComponent(u.pathname==='/'?'/documents.html':u.pathname); const target=path.resolve(ROOT,'.'+rel); if(!target.startsWith(ROOT+path.sep) && target!==ROOT) return send(res,403,'Forbidden','text/plain');
  if(!fs.existsSync(target)||fs.statSync(target).isDirectory()) return send(res,404,'Not found','text/plain');
  const ext=path.extname(target); res.writeHead(200,{'Content-Type':MIME[ext]||'application/octet-stream'}); fs.createReadStream(target).pipe(res);
 } catch(e){ send(res,500,{error:e.message||'Server error.'}); }
});
server.listen(PORT,'127.0.0.1',()=>console.log(`Romanticism Wiki is running at http://127.0.0.1:${PORT}/documents.html`));
