#!/usr/bin/env node
// Prints a project's WMC datasets (id, subject, session, tags). Usage: node scripts/list-wmc.mjs <projectId>
import { UPSTREAM, readToken } from './proxy-lib.mjs';

const project = process.argv[2];
if (!project) { console.error('Usage: node scripts/list-wmc.mjs <projectId>'); process.exit(2); }
let token;
try { token = readToken(); } catch (error) { console.error(error.message); process.exit(1); }

const get = async (path, query) => {
  const qs = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v))}`).join('&');
  const res = await fetch(`${UPSTREAM}/api/warehouse/${path}?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
  return res.json();
};

try {
  const wmc = (await get('datatype', { find: { name: 'neuro/wmc' }, select: 'name' })).datatypes?.[0];
  if (!wmc) throw new Error('datatype neuro/wmc not found');
  const { datasets = [] } = await get('dataset', { find: { project, datatype: wmc._id, removed: false }, select: 'meta datatype_tags storage', limit: 50 });
  for (const d of datasets) console.log([d._id, d.meta?.subject ?? '-', d.meta?.session ?? '-', (d.datatype_tags ?? []).join(',') || '-', d.storage ?? '-'].join('\t'));
  console.error(`${datasets.length} WMC dataset(s); id, subject, session, tags, storage`);
} catch (error) { console.error(error.message); process.exit(1); }
