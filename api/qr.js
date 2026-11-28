import QRCode from 'qrcode';
import { adminOk, json, readState } from './_data.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido.' });
  if (!adminOk(req)) return json(res, 401, { error: 'Ingresá la clave del encargado.' });
  const token = String(req.body?.token || '');
  if (!/^[a-f0-9]{48}$/.test(token)) return json(res, 400, { error: 'No se pudo crear el QR personal.' });
  try {
    const { state } = await readState();
    const person = state.roster.find(p => p.inviteToken === token && p.status === 'pendiente' && Date.now() < Date.parse(p.inviteExpiresAt));
    if (!person) return json(res, 410, { error: 'El enlace personal venció o ya se utilizó.' });
    const origin = String(req.headers.origin || 'https://qr-guerrier.vercel.app').replace(/\/$/, '');
    const inviteUrl = `${origin}/?invite=${token}`;
    const svg = await QRCode.toString(inviteUrl, {
      type: 'svg', errorCorrectionLevel: 'M', margin: 2, width: 240,
      color: { dark: '#10271f', light: '#ffffff' },
    });
    res.status(200).setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.end(JSON.stringify({ svg }));
  } catch (error) {
    console.error('qr error', error);
    return json(res, 500, { error: 'No se pudo preparar el QR. Copiá el enlace personal.' });
  }
}

