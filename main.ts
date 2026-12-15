// SPDX-License-Identifier: MIT
import { closeSync, openSync, readdirSync, readFileSync, writeSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
const rows = JSON.parse(readFileSync(inDir + '/' + name, 'utf8'));

const NEEDS_QUOTE = /[",\n\r]/;
function cell(s) {
  if (!NEEDS_QUOTE.test(s)) return s;
  return '"' + s.replaceAll('"', '""') + '"';
}

// Path cache: each distinct key path is built once as [columnName, provisionalId, childCache].
// Provisional ids are assigned only to leaf columns (an empty object names no column, and a
// path that is an object in one row may be a leaf in another), unified through colIdx so a
// dotted key and the same nested path share one column.
const colIdx = Object.create(null);
const colsProv = [];
const flatRows = new Array(rows.length);
let totalCells = 0;

function walk(obj, prefix, cache, out) {
  for (const k in obj) {
    const v = obj[k];
    let e = cache[k];
    if (e === undefined) {
      e = cache[k] = [prefix === '' ? k : prefix + '.' + k, -1, null];
    }
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      if (e[2] === null) e[2] = Object.create(null);
      walk(v, e[0], e[2], out);
      continue;
    }
    if (e[1] < 0) {
      let id = colIdx[e[0]];
      if (id === undefined) {
        id = colsProv.length;
        colIdx[e[0]] = id;
        colsProv.push(e[0]);
      }
      e[1] = id;
    }
    out.push(
      e[1],
      Array.isArray(v)
        ? cell(JSON.stringify(v))
        : v === null
          ? ''
          : typeof v === 'string'
            ? cell(v)
            : String(v),
    );
  }
}

const topCache = Object.create(null);
for (let i = 0; i < rows.length; i++) {
  const out = [];
  walk(rows[i], '', topCache, out);
  flatRows[i] = out;
  totalCells += out.length / 2;
}

const cols = colsProv.slice().sort();
const cn = cols.length;
const remap = new Array(cn);
for (let j = 0; j < cn; j++) remap[colIdx[cols[j]]] = j;

// Write in pieces: flush the accumulated rope once it is large, rather than
// materialising and encoding the whole output as one string at the end.
const fd = openSync(outDir + '/' + name.slice(0, -3) + '.out', 'w');
let buf = cols.map(cell).join(',') + '\n';
if (rows.length > 0 && (totalCells / rows.length) * 3 < cn) {
  // Sparse table: sort each row's few cells by column and fill gaps with comma runs,
  // instead of joining a mostly-empty line of cn fields per row.
  for (const o of flatRows) {
    const pairs = [];
    for (let i = 0; i < o.length; i += 2) pairs.push([remap[o[i]], o[i + 1]]);
    pairs.sort((a, b) => a[0] - b[0]);
    if (pairs.length === 0) {
      buf += ','.repeat(cn - 1) + '\n';
      if (buf.length > 65536) {
        writeSync(fd, buf);
        buf = '';
      }
      continue;
    }
    let line = ','.repeat(pairs[0][0]) + pairs[0][1];
    let prev = pairs[0][0];
    for (let i = 1; i < pairs.length; i++) {
      line += ','.repeat(pairs[i][0] - prev) + pairs[i][1];
      prev = pairs[i][0];
    }
    buf += line + ','.repeat(cn - 1 - prev) + '\n';
    if (buf.length > 65536) {
      writeSync(fd, buf);
      buf = '';
    }
  }
} else {
  const line = new Array(cn).fill('');
  for (const o of flatRows) {
    for (let i = 0; i < o.length; i += 2) {
      const j = remap[o[i]];
      o[i] = j;
      line[j] = o[i + 1];
    }
    buf += line.join(',') + '\n';
    for (let i = 0; i < o.length; i += 2) line[o[i]] = '';
    if (buf.length > 65536) {
      writeSync(fd, buf);
      buf = '';
    }
  }
}
if (buf !== '') writeSync(fd, buf);
closeSync(fd);
