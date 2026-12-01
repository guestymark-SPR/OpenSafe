'use strict';
// Find documents on this PC (2.65): looks through the folders you choose for document files, skipping Windows'
// own folders, programs, hidden and system folders, and OpenSafe's own data. Nothing is added until you pick.
// Reading only: it lists files and works out each one's fingerprint (to spot ones already in OpenSafe).
// OneDrive: Node can't tell which files are kept only online, and reading one downloads it, so OneDrive is unticked
// to start with and its files aren't fingerprinted (they're only read if you add them).

const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');

const TYPES = {
  docs: { label: 'Documents (PDF, Word, OpenDocument, RTF)', exts: ['.pdf', '.doc', '.docx', '.odt', '.rtf', '.pages'] },
  email: { label: 'Saved emails (.eml, .msg)', exts: ['.eml', '.msg'] },
  sheets: { label: 'Spreadsheets (Excel, CSV, OpenDocument)', exts: ['.xlsx', '.xls', '.csv', '.ods'] },
  scans: { label: 'Pictures that may be scanned letters (JPG, PNG, HEIC, TIFF)', exts: ['.jpg', '.jpeg', '.png', '.heic', '.tif', '.tiff'] },
  text: { label: 'Plain text files (.txt)', exts: ['.txt'] }
};
// folder names never looked in (any depth), compared lower case
const SKIP_DIRS = new Set(['windows', 'program files', 'program files (x86)', 'programdata', 'appdata', '$recycle.bin', 'system volume information', 'recovery',
  'perflogs', 'msocache', 'node_modules', '.git', '.svn', '.cache', '.npm', '.vscode', 'site-packages', '__pycache__', 'steamapps', 'steamlibrary', 'epic games',
  'xboxgames', 'windowsapps', 'config.msi', '$windows.~bt', '$windows.~ws', 'onedrivetemp', 'intel', 'amd', 'nvidia', 'drivers']);
const SKIP_FILE = /^(~\$|\.|thumbs\.db$|desktop\.ini$)/i;

/** Places worth looking in on this PC: the usual folders in your home folder, OneDrive, and other drives. */
function places(home = os.homedir(), env = process.env, platform = process.platform, exists = fs.existsSync) {
  const out = [];
  const add = (label, p, on, note) => { if (p && exists(p) && !out.some(x => path.resolve(x.path).toLowerCase() === path.resolve(p).toLowerCase())) out.push({ label, path: p, on: !!on, note: note || '' }); };
  for (const [l, n] of [['Documents', 'Documents'], ['Desktop', 'Desktop'], ['Downloads', 'Downloads']]) add(l, path.join(home, n), true);
  add('OneDrive', env.OneDriveConsumer || env.OneDrive || path.join(home, 'OneDrive'), false, 'Files kept only online are downloaded if you add them');
  add('Pictures', path.join(home, 'Pictures'), false, 'Mostly photos: tick if you scan letters to here');
  if (platform === 'win32') for (const d of 'CDEFGHIJKLMNOPQRSTUVWXYZ') { const p = d + ':\\'; if (d !== 'C' && exists(p)) add(`Drive ${d}:`, p, false, 'A whole drive: slower'); }
  add('Your whole home folder', home, false, 'Everything under ' + path.basename(home) + ': slower');
  return out;
}

/**
 * Walk the chosen folders. Calls onProgress({ folders, found, at }) now and then. Returns { files, more, stopped, folders }.
 * files: [{ path, name, ext, size, mtime, root, rel }] (rel: the folder inside the root, " / " between levels).
 * opts: { exts, max (5000), maxDepth (12), skip (paths not to go into, e.g. OpenSafe's data), signal }
 */
async function walk(roots, opts = {}) {
  const exts = new Set((opts.exts || TYPES.docs.exts).map(e => e.toLowerCase())), max = opts.max || 5000, maxDepth = opts.maxDepth || 12;
  const skip = new Set((opts.skip || []).map(p => path.resolve(p).toLowerCase()));
  const files = [], seenDirs = new Set(); let folders = 0, more = false, last = 0;
  const tick = (at) => { const now = Date.now(); if (opts.onProgress && now - last > 250) { last = now; opts.onProgress({ folders, found: files.length, at }); } };
  const go = async (dir, root, rel, depth) => {
    if (more || (opts.signal && opts.signal.aborted)) return;
    const key = path.resolve(dir).toLowerCase(); if (seenDirs.has(key) || skip.has(key)) return; seenDirs.add(key);
    let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
    folders++; tick(dir);
    for (const n of ents) {
      if (more || (opts.signal && opts.signal.aborted)) return;
      if (SKIP_FILE.test(n.name)) continue;
      const p = path.join(dir, n.name);
      if (n.isDirectory()) { if (depth < maxDepth && !SKIP_DIRS.has(n.name.toLowerCase())) await go(p, root, rel ? rel + ' / ' + n.name : n.name, depth + 1); continue; }
      if (!n.isFile()) continue; // links and the like are left alone
      const ext = path.extname(n.name).toLowerCase(); if (!exts.has(ext)) continue;
      let st; try { st = await fs.promises.stat(p); } catch (_) { continue; }
      if (!st.size || st.size > (opts.maxSize || 500 * 1024 * 1024)) continue;
      if (files.length >= max) { more = true; return; }
      files.push({ path: p, name: n.name, ext, size: st.size, mtime: st.mtime.toISOString().slice(0, 10), root, rel });
    }
  };
  for (const r of roots) await go(r, r, '', 0);
  if (opts.onProgress) opts.onProgress({ folders, found: files.length, at: '' });
  return { files, more, stopped: !!(opts.signal && opts.signal.aborted), folders };
}

/** A file's fingerprint (sha256), read in pieces so big files don't fill the memory. */
function sha(p) {
  return new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(p).on('data', d => h.update(d)).on('error', rej).on('end', () => res(h.digest('hex'))); });
}
/** The folder an added file goes in: the place's name, then the folders inside it. */
function folderFor(f) { const top = path.basename(f.root.replace(/[\\/]+$/, '')) || f.root.replace(/[:\\/]+/g, '') || 'PC'; return (f.rel ? top + ' / ' + f.rel : top).slice(0, 120); }

module.exports = { TYPES, SKIP_DIRS, places, walk, sha, folderFor };
