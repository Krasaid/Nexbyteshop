// Adaptador exclusivo del laboratorio. No acepta URL ni credenciales externas.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';

const project = 'demo-nexbyteshop';
const host = '127.0.0.1:8080';
const root = 'projects/' + project + '/databases/(default)/documents';
const collections = ['admins', 'categories', 'products', 'packages', 'orders', 'movements', 'audit', 'catalogs', 'sync', 'quotes'];

export function requireEmulator(env = process.env) {
  if (env.GCLOUD_PROJECT !== project || env.FIRESTORE_EMULATOR_HOST !== host) {
    throw new Error('Solo se admite demo-nexbyteshop en el emulador 127.0.0.1:8080.');
  }
}

async function request(path, body) {
  requireEmulator();
  const res = await fetch('http://' + host + '/v1/' + root + path, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error('Firestore local rechazó la operación (' + res.status + ').');
  return res.json();
}

function checkPath(path) {
  const parts = path.split('/');
  if (parts.length !== 2 || !collections.includes(parts[0]) || !/^[\w-]+$/.test(parts[1])) {
    throw new Error('Ruta de documento fuera del esquema del laboratorio.');
  }
}

export async function snapshot() {
  const docs = {};
  for (const collection of collections) {
    let token = '';
    do {
      const result = await request('/' + collection + '?pageSize=100&pageToken=' + encodeURIComponent(token));
      for (const doc of result.documents ?? []) {
        const path = doc.name.slice(root.length + 1);
        checkPath(path);
        docs[path] = { fields: doc.fields ?? {}, updateTime: doc.updateTime };
      }
      token = result.nextPageToken;
    } while (token);
  }
  return docs;
}

export function fieldsOf(docs) {
  return Object.fromEntries(Object.entries(docs).map(([path, doc]) => [path, doc.fields]));
}

export function encode(value) {
  if (Array.isArray(value)) return { arrayValue: value.length ? { values: value.map(encode) } : {} };
  if (value && typeof value === 'object') {
    return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) } };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (Number.isSafeInteger(value)) return { integerValue: String(value) };
  throw new Error('Tipo no admitido en la proyección.');
}

export function decode(value) {
  if (value.mapValue) return Object.fromEntries(Object.entries(value.mapValue.fields ?? {}).map(([k, v]) => [k, decode(v)]));
  if (value.arrayValue) return (value.arrayValue.values ?? []).map(decode);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('timestampValue' in value) return Date.parse(value.timestampValue);
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  throw new Error('Tipo inesperado en inventario o pedidos.');
}

const checksum = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

export async function backup(file) {
  const docs = await snapshot();
  if (!Object.keys(docs).length || !isDeepStrictEqual(docs, await snapshot())) {
    throw new Error('Base vacía o inestable. Pausa las escrituras antes del respaldo.');
  }
  const data = { version: 1, project, createdAt: new Date().toISOString(), docs };
  writeFileSync(file, JSON.stringify({ data, sha256: checksum(data) }), { flag: 'wx', mode: 0o600 });
  return Object.keys(docs).length;
}

export function readBackup(file) {
  const { data, sha256 } = JSON.parse(readFileSync(file, 'utf8'));
  if (data?.version !== 1 || data.project !== project || checksum(data) !== sha256 || !Object.keys(data.docs).length) {
    throw new Error('Respaldo inválido o alterado.');
  }
  for (const path of Object.keys(data.docs)) checkPath(path);
  return data;
}

// Un solo commit con precondiciones. No fragmentar una operación de recuperación.
export async function commit(before, after, apply) {
  const writes = [];
  for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
    checkPath(path);
    if (isDeepStrictEqual(before[path]?.fields, after[path])) continue;
    const name = root + '/' + path;
    const currentDocument = before[path] ? { updateTime: before[path].updateTime } : { exists: false };
    writes.push(after[path] ? { update: { name, fields: after[path] }, currentDocument } : { delete: name, currentDocument });
  }
  if (writes.length > 500 || Buffer.byteLength(JSON.stringify(writes)) > 8_000_000) {
    throw new Error('Operación fuera del límite local de recuperación atómica.');
  }
  if (apply && writes.length) {
    if (!isDeepStrictEqual(before, await snapshot())) throw new Error('Cambios concurrentes. Repite el ensayo.');
    await request(':commit', { writes });
    if (!isDeepStrictEqual(fieldsOf(await snapshot()), after)) throw new Error('La verificación posterior no coincide.');
  }
  return writes.length;
}
