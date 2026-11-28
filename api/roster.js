import { BlobPreconditionFailedError } from '@vercel/blob';
import { adminOk, json, readState, writeState } from './_data.js';

const MAX_WRITE_ATTEMPTS = 10;

function retryDelay(attempt) {
  return new Promise(resolve => setTimeout(resolve, Math.min(150 * (attempt + 1), 1000)));
}

function isPreconditionFailed(error) {
  return error instanceof BlobPreconditionFailedError ||
    error?.constructor?.name === 'BlobPreconditionFailedError' ||
    error?.status === 412 ||
    error?.statusCode === 412;
}

export default async function handler(req, res) {
  if (!adminOk(req)) return json(res, 401, { error: 'Ingresá la clave del encargado.' });
  try {
    if (req.method === 'GET') {
      const { state } = await readState();
      return json(res, 200, {
        eventName: state.eventName || 'Evento activo',
        roster: (state.roster || []).map(({ id, name, dni, alias, paid, paidAt }) => ({ id, name, dni, alias, paid: Boolean(paid), paidAt: paidAt || null })),
        updatedAt: state.updatedAt || null,
      });
    }
    if (req.method === 'POST') {
      const { name, dni, alias } = req.body || {};
      const doc = String(dni || '').replace(/[^0-9]/g, '');
      const cleanName = String(name || '').trim().replace(/\s+/g, ' ');
      const cleanAlias = String(alias || '').trim().toLowerCase();
      if (!/^[0-9]{7,8}$/.test(doc) || cleanName.length < 3 || cleanName.length > 70 || !/^[a-z0-9._-]{6,30}$/.test(cleanAlias)) {
        return json(res, 400, { error: 'Revisá el nombre, el DNI y el alias.' });
      }
      for (let tries = 0; tries < MAX_WRITE_ATTEMPTS; tries++) {
        const { state, etag } = await readState();
        state.roster ||= [];
        if (state.roster.some(person => person.dni === doc)) {
          return json(res, 409, { error: 'Ese DNI ya está cargado para este evento. Revisá la nómina antes de volver a cargarlo.' });
        }
        const now = new Date().toISOString();
        const person = { id: crypto.randomUUID(), name: cleanName, dni: doc, alias: cleanAlias, paid: false, paidAt: null, status: 'recibido', createdAt: now };
        state.roster.push(person);
        state.reviews = [];
        try {
          await writeState(state, etag);
          return json(res, 201, { ok: true, message: 'Trabajador guardado en la nómina.', person: { id: person.id, name: person.name, dni: person.dni, alias: person.alias, paid: false, paidAt: null } });
        } catch (error) {
          if (!isPreconditionFailed(error)) throw error;
          console.warn('roster conditional write conflict', { method: req.method, attempt: tries + 1 });
          await retryDelay(tries);
        }
      }
      return json(res, 409, { error: 'La nómina cambió al mismo tiempo. Actualizá e intentá de nuevo.' });
    }
    if (req.method === 'PATCH') {
      const personId = String(req.body?.personId || '');
      const paid = req.body?.paid;
      if (!personId || typeof paid !== 'boolean') {
        return json(res, 400, { error: 'No se pudo actualizar el estado de pago.' });
      }
      for (let tries = 0; tries < MAX_WRITE_ATTEMPTS; tries++) {
        const { state, etag } = await readState();
        const person = (state.roster || []).find(item => item.id === personId);
        if (!person) return json(res, 404, { error: 'La persona ya no está en esta nómina.' });
        person.paid = paid;
        person.paidAt = paid ? (person.paidAt || new Date().toISOString()) : null;
        try {
          await writeState(state, etag);
          return json(res, 200, { ok: true, personId, paid: person.paid, paidAt: person.paidAt });
        } catch (error) {
          if (!isPreconditionFailed(error)) throw error;
          console.warn('roster conditional write conflict', { method: req.method, attempt: tries + 1 });
          await retryDelay(tries);
        }
      }
      return json(res, 409, { error: 'No se pudo actualizar el pago porque hubo cambios simultáneos. Actualizá e intentá de nuevo.' });
    }
    if (req.method === 'DELETE') {
      if (req.body?.personId) {
        const personId = String(req.body.personId);
        for (let tries = 0; tries < MAX_WRITE_ATTEMPTS; tries++) {
          const { state, etag } = await readState();
          const person = (state.roster || []).find(item => item.id === personId);
          if (!person) return json(res, 404, { error: 'La persona ya no está en esta nómina.' });
          state.roster = state.roster.filter(item => item.id !== personId);
          state.reviews = (state.reviews || []).filter(review => review.personId !== personId);
          try {
            await writeState(state, etag);
            return json(res, 200, { ok: true });
          } catch (error) {
            if (!isPreconditionFailed(error)) throw error;
          console.warn('roster conditional write conflict', { method: req.method, attempt: tries + 1 });
          await retryDelay(tries);
          }
        }
        return json(res, 409, { error: 'La nómina cambió al mismo tiempo. Actualizá e intentá de nuevo.' });
      }
      if (req.body?.confirm !== 'FINALIZAR EVENTO') return json(res, 400, { error: 'Confirmación inválida.' });
      for (let tries = 0; tries < MAX_WRITE_ATTEMPTS; tries++) {
        const { etag } = await readState();
        try {
          await writeState({ eventName: 'Evento activo', roster: [], reviews: [], updatedAt: null }, etag);
          return json(res, 200, { ok: true });
        } catch (error) {
          if (!isPreconditionFailed(error)) throw error;
          console.warn('roster conditional write conflict', { method: req.method, attempt: tries + 1 });
          await retryDelay(tries);
        }
      }
      return json(res, 409, { error: 'La nómina cambió al mismo tiempo. Actualizá e intentá de nuevo.' });
    }
    return json(res, 405, { error: 'Método no permitido.' });
  } catch (error) {
    console.error('roster error', error);
    return json(res, 500, { error: 'No se pudo guardar la nómina. Probá de nuevo.' });
  }
}