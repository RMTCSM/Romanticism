#!/usr/bin/env node
// Romanticism local wiki helper with independent Researcher and SCP archives.
// Existing ./documents/*.md records are migrated once, preserving their metadata.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const LEGACY_DOCS = path.join(ROOT, 'documents');
const ARCHIVES = {
  researcher: path.join(ROOT, 'documents-researcher'),
  scp: path.join(ROOT, 'documents-scp')
};
const MIGRATION_MARKER = path.join(ROOT, '.archive-migration-v1.json');
const PORT = Number(process.env.WIKI_PORT || 4179);
const MIME = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.md':'text/markdown; charset=utf-8', '.png':'image/png', '.svg':'image/svg+xml'
};

for (const dir of Object.values(ARCHIVES)) fs.mkdirSync(dir, {recursive:true});
if (!fs.existsSync(LEGACY_DOCS)) fs.mkdirSync(LEGACY_DOCS, {recursive:true});

function send(res, code, data, type='application/json; charset=utf-8') {
  res.writeHead(code, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': `http://127.0.0.1:${PORT}`,
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(typeof data === 'string' ? data : JSON.stringify(data));
}
function safeId(v) { return /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(v || '')); }
function archiveName(v) { return v === 'scp' ? 'scp' : 'researcher'; }
function archiveDir(v) { return ARCHIVES[archiveName(v)]; }
function hash(pw) { return crypto.createHash('sha256').update(String(pw)).digest('hex'); }
function parseFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const m = raw.match(/^<!-- WIKI_META\s*\n([\s\S]*?)\n-->(?:\r?\n)?/);
  if (!m) return null;
  try {
    const meta = JSON.parse(m[1]);
    return {...meta, body:raw.slice(m[0].length), bodyFormat:meta.bodyFormat || 'markdown'};
  } catch { return null; }
}
function metadataOf(d, archive) {
  const a = archiveName(archive);
  return {
    id:d.id, title:d.title, category:d.category || (a === 'scp' ? 'SCP' : 'FSD'),
    originPortal:a, appearance:a === 'scp' ? 'dark' : 'light',
    date:d.date || new Date().toISOString().slice(0,10),
    classification:d.classification || 'LEVEL 2 · RESTRICTED',
    locked:!!d.locked, passwordHash:d.passwordHash || '', hint:d.hint || '',
    bodyFormat:d.bodyFormat || 'markdown', format:d.format || 'DOCUMENT',
    refNo:d.refNo || '', status:d.status || 'Draft', version:d.version || '1.0',
    author:d.author || '', department:d.department || d.category || '',
    related:d.related || '', note:d.note || '', pinned:!!d.pinned,
    indexHidden:!!d.indexHidden, unicodeSource:d.unicodeSource || '',
    unicodeHint:d.unicodeHint || '', updatedAt:d.updatedAt || new Date().toISOString()
  };
}
function serialize(d, archive) {
  return '<!-- WIKI_META\n' + JSON.stringify(metadataOf(d, archive), null, 2) + '\n-->\n' + (d.body || '');
}
function allDocs(archive) {
  const dir = archiveDir(archive);
  fs.mkdirSync(dir, {recursive:true});
  return fs.readdirSync(dir).filter(f => f.endsWith('.md'))
    .map(f => parseFile(path.join(dir, f))).filter(Boolean)
    .sort((a,b) => (b.date || '').localeCompare(a.date || ''));
}
function publicDoc(d) {
  const {passwordHash, ...rest} = d;
  return {...rest, passwordHash:d.locked ? (passwordHash || '') : ''};
}
async function body(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 5e6) throw Error('Request too large'); }
  return s ? JSON.parse(s) : {};
}
function writeDocument(d, archive, existing=null) {
  const a = archiveName(archive);
  if (!safeId(d.id) || !String(d.title || '').trim()) throw Error('A valid ID and title are required.');
  const dir = archiveDir(a);
  fs.mkdirSync(dir, {recursive:true});
  const file = path.join(dir, d.id + '.md');
  let passwordHash = '';
  if (d.locked) {
    if (d.password) passwordHash = hash(d.password);
    else if (existing && existing.locked) passwordHash = existing.passwordHash || '';
    else if (d.passwordHash) passwordHash = String(d.passwordHash);
    else throw Error('Set a password for a locked document.');
  }
  const clean = {
    ...d,
    id:String(d.id), title:String(d.title).trim(),
    category:String(d.category || (a === 'scp' ? 'SCP' : 'FSD')).trim(),
    originPortal:a, appearance:a === 'scp' ? 'dark' : 'light',
    date:String(d.date || new Date().toISOString().slice(0,10)),
    classification:String(d.classification || 'LEVEL 2 · RESTRICTED').trim(),
    locked:!!d.locked, passwordHash, hint:String(d.hint || ''),
    body:String(d.body || ''), bodyFormat:d.bodyFormat === 'html' ? 'html' : 'markdown',
    format:String(d.format || 'DOCUMENT'), refNo:String(d.refNo || ''),
    status:String(d.status || 'Draft'), version:String(d.version || '1.0'),
    author:String(d.author || ''), department:String(d.department || d.category || ''),
    related:String(d.related || ''), note:String(d.note || ''),
    pinned:!!d.pinned, indexHidden:!!d.indexHidden,
    unicodeSource:String(d.unicodeSource || ''), unicodeHint:String(d.unicodeHint || ''),
    updatedAt:new Date().toISOString()
  };
  fs.writeFileSync(file, serialize(clean, a), 'utf8');
  return clean;
}

// One-time compatibility migration from the former shared documents/ folder.
// Legacy records are assigned by their saved originPortal; records with no origin go to Researcher.
function migrateLegacyOnce() {
  if (fs.existsSync(MIGRATION_MARKER)) return;
  const moved = {researcher:0, scp:0, source:'legacy-markdown'};
  const legacyFiles = fs.readdirSync(LEGACY_DOCS).filter(f => f.endsWith('.md'));
  for (const name of legacyFiles) {
    const full = path.join(LEGACY_DOCS, name);
    const d = parseFile(full);
    if (!d || !safeId(d.id)) continue;
    const dest = archiveName(d.originPortal);
    const target = path.join(archiveDir(dest), d.id + '.md');
    if (!fs.existsSync(target)) {
      // Preserve old locked hashes and all metadata during migration.
      const clean = {...d, originPortal:dest, appearance:dest === 'scp' ? 'dark' : 'light'};
      fs.writeFileSync(target, serialize(clean, dest), 'utf8');
      moved[dest]++;
    }
  }
  // Older starter projects may have only a pinned JSON snapshot and no Markdown records.
  if (!legacyFiles.length) {
    const snapshot = path.join(ROOT, 'documents.json');
    if (fs.existsSync(snapshot)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
        const list = Array.isArray(parsed) ? parsed : parsed.documents;
        if (Array.isArray(list)) {
          moved.source = 'documents.json';
          for (const d of list) {
            if (!d || !safeId(d.id) || !String(d.title || '').trim()) continue;
            const dest = archiveName(d.originPortal);
            const target = path.join(archiveDir(dest), d.id + '.md');
            if (!fs.existsSync(target)) {
              const clean = {...d, body:String(d.body || ''), passwordHash:d.passwordHash || '', originPortal:dest};
              fs.writeFileSync(target, serialize(clean, dest), 'utf8');
              moved[dest]++;
            }
          }
        }
      } catch (e) { console.warn('Could not migrate documents.json:', e.message); }
    }
  }
  fs.writeFileSync(MIGRATION_MARKER, JSON.stringify({...moved, completedAt:new Date().toISOString()}, null, 2));
  if (moved.researcher || moved.scp) console.log(`Archive migration: ${moved.researcher} Researcher, ${moved.scp} SCP record(s).`);
}
migrateLegacyOnce();

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, '');
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const archive = archiveName(u.searchParams.get('archive'));
  try {
    if (u.pathname === '/api/docs' && req.method === 'GET')
      return send(res, 200, allDocs(archive).map(d => ({...publicDoc(d), passwordHash:undefined})));

    if (u.pathname === '/api/doc' && req.method === 'POST') {
      const d = await body(req);
      const file = safeId(d.id) ? path.join(archiveDir(archive), d.id + '.md') : '';
      const existing = file && fs.existsSync(file) ? parseFile(file) : null;
      const clean = writeDocument(d, archive, existing);
      return send(res, 200, {ok:true, document:publicDoc(clean), archive});
    }

    if (u.pathname === '/api/import' && req.method === 'POST') {
      const payload = await body(req);
      const list = Array.isArray(payload) ? payload : payload.documents;
      if (!Array.isArray(list) || !list.length) return send(res, 400, {error:'No documents were supplied.'});
      let count = 0; const errors = [];
      for (const d of list) {
        try {
          if (!safeId(d.id) || !String(d.title || '').trim()) throw Error('Invalid document ID or title.');
          const target = path.join(archiveDir(archive), d.id + '.md');
          const existing = fs.existsSync(target) ? parseFile(target) : null;
          writeDocument({...d, passwordHash:d.passwordHash || ''}, archive, existing);
          count++;
        } catch (e) { errors.push({id:d && d.id || '', error:e.message}); }
      }
      return send(res, 200, {ok:errors.length === 0, count, errors, archive});
    }

    const verify = u.pathname.match(/^\/api\/unlock\/([a-z0-9-]+)$/);
    if (verify && req.method === 'POST') {
      const file = path.join(archiveDir(archive), verify[1] + '.md');
      if (!fs.existsSync(file)) return send(res, 404, {error:'Document not found.'});
      const d = parseFile(file), x = await body(req);
      return send(res, 200, {ok:!!d.locked && hash(x.password || '') === d.passwordHash});
    }

    const del = u.pathname.match(/^\/api\/doc\/([a-z0-9-]+)$/);
    if (del && req.method === 'DELETE') {
      if (!safeId(del[1])) return send(res, 400, {error:'Invalid ID.'});
      const f = path.join(archiveDir(archive), del[1] + '.md');
      if (!fs.existsSync(f)) return send(res, 404, {error:'Not found.'});
      fs.unlinkSync(f);
      return send(res, 200, {ok:true, archive});
    }

    if (u.pathname === '/api/export' && req.method === 'POST') {
      const file = `documents-${archive}.json`;
      const data = allDocs(archive).map(publicDoc);
      fs.writeFileSync(path.join(ROOT, file), JSON.stringify(data, null, 2), 'utf8');
      return send(res, 200, {ok:true, count:data.length, file, archive});
    }

    if (u.pathname.startsWith('/api/')) return send(res, 404, {error:'Unknown API endpoint.'});
    const rel = decodeURIComponent(u.pathname === '/' ? '/documents.html' : u.pathname);
    const target = path.resolve(ROOT, '.' + rel);
    if (!target.startsWith(ROOT + path.sep) && target !== ROOT) return send(res, 403, 'Forbidden', 'text/plain');
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
    const ext = path.extname(target);
    res.writeHead(200, {'Content-Type':MIME[ext] || 'application/octet-stream', 'Cache-Control':'no-store'});
    fs.createReadStream(target).pipe(res);
  } catch (e) { send(res, 500, {error:e.message || 'Server error.'}); }
});
server.listen(PORT, '127.0.0.1', () => console.log(`Romanticism Wiki is running at http://127.0.0.1:${PORT}/documents.html`));
