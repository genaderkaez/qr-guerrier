import { del, get, list, put } from '@vercel/blob';

const LEGACY_PATH = 'guerrier/current-event.json';
const MIGRATION_PATH = 'guerrier-v2/migration.json';
const PEOPLE_PREFIX = 'guerrier-v2/people/';
const PAYMENTS_PREFIX = 'guerrier-v2/payments/';
const EMPTY = { eventName: 'Evento activo', roster: [], reviews: [], updatedAt: null };

export function json(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(body));
}

export function adminOk(req) {
  const expected = process.env.GUERRIER_ADMIN_KEY || '';
  const got = String(req.headers.authorization || '').replace(/^Bearer\\s+/i, '');
  return expected.length >= 20 && got.length === expected.length && timingSafeEqual(got, expected);
}

function timingSafeEqual(a, b) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isNotFound(error) {
  return error?.status === 404 || error?.statusCode === 404 || error?.constructor?.name === 'BlobNotFoundError';
}

function isAlreadyExists(error) {
  return error?.constructor?.name === 'BlobAlreadyExistsError' || /already exists/i.test(error?.message || '');
}

async function readJson(pathname) {
  try {
    const file = await get(pathname, { access: 'private', useCache: false });
    return file ? JSON.parse(await new Response(file.stream).text()) : null;
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function listAll(prefix) {
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
    blobs.push(...(page.blobs || []));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return blobs;
}

async function putOnce(pathname, value) {
  return put(pathname, JSON.stringify(value), {
    access: 'private',
    addRandomSuffix: false,
    contentType: 'application/json; charset=utf-8',
    cacheControlMaxAge: 60,
  });
}

function personPath(id) {
  return PEOPLE_PREFIX + encodeURIComponent(id) + '.json';
}

function paymentPath(personId, opId) {
  return PAYMENTS_PREFIX + encodeURIComponent(personId) + '/' + opId + '.json';
}

async function ensureMigrated() {
  if (await readJson(MIGRATION_PATH)) return;

  const legacy = await readJson(LEGACY_PATH);
  const oldRoster = Array.isArray(legacy?.roster) ? legacy.roster : [];
  for (const oldPerson of oldRoster) {
    const person = {
      id: String(oldPerson.id || crypto.randomUUID()),
      name: String(oldPerson.name || '').trim(),
      dni: String(oldPerson.dni || ''),
      alias: String(oldPerson.alias || ''),
      createdAt: oldPerson.createdAt || new Date().toISOString(),
    };
    try {
      await putOnce(personPath(person.id), person);
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }

    if (oldPerson.paid) {
      const opId = 'migration';
      try {
        await putOnce(paymentPath(person.id, opId), {
          personId: person.id,
          paid: true,
          paidAt: oldPerson.paidAt || person.createdAt,
          at: oldPerson.paidAt || person.createdAt,
          opId,
        });
      } catch (error) {
        if (!isAlreadyExists(error)) throw error;
      }
    }
  }

  try {
    await putOnce(MIGRATION_PATH, { version: 2, migratedAt: new Date().toISOString() });
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
  }
  // Keep the legacy file untouched as a rollback copy. The app ignores it after the migration marker exists.
}

async function loadPeople() {
  const blobs = await listAll(PEOPLE_PREFIX);
  const people = await Promise.all(blobs.map(blob => readJson(blob.pathname)));
  return people.filter(Boolean);
}

async function loadPaymentState() {
  const blobs = await listAll(PAYMENTS_PREFIX);
  const entries = await Promise.all(blobs.map(blob => readJson(blob.pathname)));
  const latest = new Map();
  for (const entry of entries.filter(Boolean)) {
    const previous = latest.get(entry.personId);
    if (!previous || String(entry.at).localeCompare(String(previous.at)) > 0 ||
        (entry.at === previous.at && String(entry.opId).localeCompare(String(previous.opId)) > 0)) {
      latest.set(entry.personId, entry);
    }
  }
  return latest;
}

export async function readState() {
  await ensureMigrated();
  const [people, paymentState] = await Promise.all([loadPeople(), loadPaymentState()]);
  const roster = people.map(person => {
    const payment = paymentState.get(person.id);
    return {
      ...person,
      paid: Boolean(payment?.paid),
      paidAt: payment?.paid ? (payment.paidAt || payment.at) : null,
    };
  }).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id)));
  return {
    state: { eventName: 'Evento activo', roster, reviews: [], updatedAt: new Date().toISOString() },
    etag: null,
  };
}

export async function addWorker(person) {
  await ensureMigrated();
  const { state } = await readState();
  if (state.roster.some(existing => existing.dni === person.dni)) {
    return { duplicate: true };
  }
  const saved = {
    id: crypto.randomUUID(),
    name: person.name,
    dni: person.dni,
    alias: person.alias,
    createdAt: new Date().toISOString(),
  };
  await putOnce(personPath(saved.id), saved);
  return { person: { ...saved, paid: false, paidAt: null } };
}

export async function setWorkerPaid(personId, paid) {
  await ensureMigrated();
  const people = await loadPeople();
  const person = people.find(item => item.id === personId);
  if (!person) return { missing: true };
  const payments = await loadPaymentState();
  const current = payments.get(personId);
  if (Boolean(current?.paid) === paid) {
    return { personId, paid, paidAt: paid ? (current.paidAt || current.at) : null };
  }
  const at = new Date().toISOString();
  const opId = crypto.randomUUID();
  const event = { personId, paid, paidAt: paid ? at : null, at, opId };
  await putOnce(paymentPath(personId, opId), event);
  return { personId, paid, paidAt: event.paidAt };
}

export async function removeWorker(personId) {
  await ensureMigrated();
  const people = await loadPeople();
  const person = people.find(item => item.id === personId);
  if (!person) return { missing: true };
  const paymentBlobs = await listAll(PAYMENTS_PREFIX + encodeURIComponent(personId) + '/');
  await del([personPath(personId), ...paymentBlobs.map(blob => blob.pathname)]);
  return { ok: true };
}

export async function resetRoster() {
  await ensureMigrated();
  const [people, payments] = await Promise.all([listAll(PEOPLE_PREFIX), listAll(PAYMENTS_PREFIX)]);
  const paths = [...people.map(blob => blob.pathname), ...payments.map(blob => blob.pathname)];
  if (paths.length) await del(paths);
  // Keep the legacy backup and the migration marker. The old roster stays excluded from active reads.
  return { ok: true };
}
