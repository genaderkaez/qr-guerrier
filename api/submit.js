import { json, normalizeName, readState, writeState } from './_data.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido.' });
  const { token, name, dni, alias } = req.body || {};
  const cleanToken = String(token || '');
  const cleanName = String(name || '').trim().replace(/\s+/g, ' ');
  const doc = String(dni || '').replace(/\D/g, '');
  const cleanAlias = String(alias || '').trim().toLowerCase();
  if (!/^[a-f0-9]{48}$/.test(cleanToken)) return json(res, 400, { error: 'El enlace personal no es válido.' });
  if (!/^[0-9]{7,8}$/.test(doc) || cleanName.length < 3 || cleanName.length > 70 || !/^[a-z0-9._-]{6,30}$/.test(cleanAlias)) return json(res, 400, { error: 'Revisá nombre, DNI y formato del alias.' });
  try {
    for (let tries = 0; tries < 3; tries++) {
      const { state, etag } = await readState();
      const person = state.roster.find(p => p.inviteToken === cleanToken);
      if (!person || Date.now() > Date.parse(person.inviteExpiresAt)) return json(res, 410, { error: 'El enlace venció o ya no está habilitado. Pedile ayuda al encargado.' });
      if (person.status !== 'pendiente') return json(res, 409, { error: 'Ya se recibió una respuesta para este enlace. Si hay un error, avisale al encargado.' });
      if (person.dni !== doc || normalizeName(person.name) !== normalizeName(cleanName)) {
        person.status = 'revision';
        person.reviewReason = 'Los datos escritos no coinciden con los registrados al escanear el DNI.';
        person.reviewedInput = { name: cleanName, dni: doc, alias: cleanAlias, at: new Date().toISOString() };
        state.reviews.unshift({ id: crypto.randomUUID(), name: cleanName, dni: doc, alias: cleanAlias, reason: person.reviewReason, personId: person.id, createdAt: new Date().toISOString() });
      } else {
        person.alias = cleanAlias;
        person.status = 'recibido';
        person.submittedAt = new Date().toISOString();
      }
      try {
        await writeState(state, etag);
        return person.status === 'recibido'
          ? json(res, 200, { ok: true, message: 'Alias recibido.' })
          : json(res, 202, { ok: true, message: 'Los datos quedaron en revisión del encargado.' });
      } catch (e) { if (e?.name !== 'BlobPreconditionFailedError' && e?.status !== 412) throw e; }
    }
    return json(res, 409, { error: 'No se pudo confirmar el envío. Actualizá e intentá de nuevo.' });
  } catch (error) {
    console.error('submit error', error);
    return json(res, 500, { error: 'No se pudo enviar el alias. Probá de nuevo.' });
  }
}

