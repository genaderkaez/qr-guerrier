import { adminOk, json, newToken, readState, writeState } from './_data.js';

export default async function handler(req, res) {
  if (!adminOk(req)) return json(res, 401, { error: 'Ingresá la clave del encargado.' });
  try {
    if (req.method === 'GET') {
      const { state } = await readState();
      return json(res, 200, state);
    }
    if (req.method === 'POST') {
      const { name, dni, action, personId, alias } = req.body || {};
      if (action === 'resolve-review') {
        const cleanAlias = String(alias || '').trim().toLowerCase();
        if (!/^[a-z0-9._-]{6,30}$/.test(cleanAlias)) return json(res, 400, { error: 'Revisá el formato del alias.' });
        for (let tries = 0; tries < 3; tries++) {
          const { state, etag } = await readState();
          const person = state.roster.find(p => p.id === String(personId || '') && p.status === 'revision');
          if (!person) return json(res, 404, { error: 'El caso ya no está pendiente de revisión.' });
          person.alias = cleanAlias;
          person.status = 'recibido';
          person.resolvedAt = new Date().toISOString();
          const review = state.reviews.find(r => r.personId === person.id && !r.resolvedAt);
          if (review) { review.resolvedAt = person.resolvedAt; review.status = 'resuelto por encargado'; }
          try {
            await writeState(state, etag);
            return json(res, 200, { ok: true, message: 'Alias corregido y guardado por el encargado.' });
          } catch (e) { if (e?.name !== 'BlobPreconditionFailedError' && e?.status !== 412) throw e; }
        }
        return json(res, 409, { error: 'La nómina cambió al mismo tiempo. Actualizá e intentá de nuevo.' });
      }
      const doc = String(dni || '').replace(/\D/g, '');
      const cleanName = String(name || '').trim().replace(/\s+/g, ' ');
      if (!/^[0-9]{7,8}$/.test(doc) || cleanName.length < 3 || cleanName.length > 70) return json(res, 400, { error: 'Revisá nombre y DNI.' });
      for (let tries = 0; tries < 3; tries++) {
        const { state, etag } = await readState();
        if (state.roster.some(p => p.dni === doc)) return json(res, 409, { error: 'Ese DNI ya está cargado para este evento.' });
        const inviteToken = newToken();
        const person = { id: crypto.randomUUID(), name: cleanName, dni: doc, alias: '', status: 'pendiente', inviteToken, scannedAt: new Date().toISOString(), inviteExpiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString() };
        state.roster.push(person);
        try {
          await writeState(state, etag);
          return json(res, 201, { person: { ...person, inviteUrl: `${req.headers.origin || 'https://qr-guerrier.vercel.app'}/?invite=${inviteToken}` } });
        } catch (e) { if (e?.name !== 'BlobPreconditionFailedError' && e?.status !== 412) throw e; }
      }
      return json(res, 409, { error: 'La nómina cambió al mismo tiempo. Actualizá e intentá de nuevo.' });
    }
    if (req.method === 'DELETE') {
      if (req.body?.personId) {
        const personId = String(req.body.personId);
        for (let tries = 0; tries < 3; tries++) {
          const { state, etag } = await readState();
          const person = state.roster.find(p => p.id === personId);
          if (!person) return json(res, 404, { error: 'La persona ya no está en esta nómina.' });
          state.roster = state.roster.filter(p => p.id !== personId);
          state.reviews = state.reviews.filter(review => review.personId !== personId);
          try {
            await writeState(state, etag);
            return json(res, 200, { ok: true, message: `${person.name} se eliminó de la nómina. Su enlace personal ya no funciona.` });
          } catch (e) { if (e?.name !== 'BlobPreconditionFailedError' && e?.status !== 412) throw e; }
        }
        return json(res, 409, { error: 'La nómina cambió al mismo tiempo. Actualizá e intentá de nuevo.' });
      }
      if (req.body?.confirm !== 'FINALIZAR EVENTO') return json(res, 400, { error: 'Confirmación inválida.' });
      const { state, etag } = await readState();
      await writeState({ eventName: 'Evento activo', roster: [], reviews: [], updatedAt: null }, etag);
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: 'Método no permitido.' });
  } catch (error) {
    console.error('roster error', error);
    return json(res, 500, { error: 'No se pudo guardar la nómina. Probá de nuevo.' });
  }
}

