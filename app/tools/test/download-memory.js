// Checks that a long download does not keep what it fetched in memory.
// Fetches many large pieces from a local test server through RemoteFile, the way a whole-country
// download does, and fails if memory keeps growing. Run: node --expose-gc tools/test/download-memory.js
'use strict';
const http = require('node:http');
const path = require('node:path');
const { RemoteFile } = require(path.join(__dirname, '../../main/extract.js'));

const PIECES = Number(process.env.PIECES || 600);
const PIECE = 4 * 1024 * 1024;
const block = Buffer.alloc(PIECE, 7);

const server = http.createServer((req, res) => {
  const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range || '');
  const a = +m[1]; const b = +m[2]; const n = b - a + 1;
  res.writeHead(206, { 'content-range': `bytes ${a}-${b}/999999999999`, 'content-length': n });
  res.end(block.subarray(0, n));
});

server.listen(0, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${server.address().port}/x.pmtiles`;
  const ac = new AbortController();
  const remote = new RemoteFile(url, { signal: ac.signal });
  const mem = () => { global.gc(); const m = process.memoryUsage(); return (m.heapUsed + m.arrayBuffers + m.external) / 1e6; };
  const before = mem();
  let next = 0;
  const worker = async () => { while (next < PIECES) { const i = next++; const buf = await remote.read(i * PIECE, PIECE); if (buf.length !== PIECE) throw new Error('short read'); } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await new Promise((r) => setTimeout(r, 200));
  const after = mem();
  remote.close(); server.close();
  const grew = after - before; const fetched = (PIECES * PIECE) / 1e6;
  console.log(`fetched ${fetched.toFixed(0)} MB in ${PIECES} pieces; memory grew ${grew.toFixed(0)} MB`);
  if (grew > 400) { console.log('FAIL: downloaded data is being kept in memory'); process.exit(1); }
  console.log('PASS: memory stays flat during a long download');
});
