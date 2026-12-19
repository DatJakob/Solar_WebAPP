import { get, put } from '@vercel/blob';
import { isAuthenticated } from './_auth.js';

const DATA_BLOB_PATH = 'solar-data.json';
const BLOB_WRITE_OPTIONS = {
  access: 'private',
  addRandomSuffix: false,
  allowOverwrite: true,
  contentType: 'application/json',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function logError(label, err) {
  console.error(label, err?.name || 'Error', err?.message || 'Unbekannter Fehler');
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidSolarData(data) {
  return (
    isPlainObject(data) &&
    data.version === 1 &&
    isPlainObject(data.settings) &&
    Array.isArray(data.systems) &&
    Array.isArray(data.readings)
  );
}

function isNotFoundError(err) {
  if (!err || typeof err !== 'object') {
    return false;
  }
  if (err.name === 'BlobNotFoundError') {
    return true;
  }
  if (err.statusCode === 404 || err.status === 404) {
    return true;
  }
  return typeof err.message === 'string' && /not found|does not exist/i.test(err.message);
}

function getDailyBackupPath(date = new Date()) {
  const day = date.toISOString().slice(0, 10);
  return `backups/solar-data-${day}.json`;
}

function checkRequestAccess(request) {
  if (!isAuthenticated(request)) {
    return jsonResponse(
      { error: 'Anmeldung erforderlich.', code: 'AUTH_REQUIRED' },
      401,
    );
  }
  if (!(process.env.BLOB_READ_WRITE_TOKEN || '').trim()) {
    return jsonResponse(
      { error: 'Cloud-Speicher ist nicht konfiguriert.' },
      503,
    );
  }
  return null;
}

export async function GET(request) {
  const accessError = checkRequestAccess(request);
  if (accessError) {
    return accessError;
  }

  try {
    const result = await get(DATA_BLOB_PATH, {
      access: 'private',
      useCache: false,
    });

    if (result === null || result.statusCode === 404) {
      return jsonResponse({ initialized: false }, 200);
    }

    if (!result.stream) {
      throw new Error('Blob-Stream fehlt.');
    }

    const rawText = await new Response(result.stream).text();
    const data = JSON.parse(rawText);
    return jsonResponse({ initialized: true, data }, 200);
  } catch (err) {
    if (isNotFoundError(err)) {
      return jsonResponse({ initialized: false }, 200);
    }
    logError('GET /api/data failed:', err);
    return jsonResponse({ error: 'Daten konnten nicht geladen werden.' }, 500);
  }
}

export async function PUT(request) {
  const accessError = checkRequestAccess(request);
  if (accessError) {
    return accessError;
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: 'Ungültiges Datenformat.' }, 400);
  }

  if (!isValidSolarData(payload)) {
    return jsonResponse({ error: 'Ungültiges Datenformat.' }, 400);
  }

  const serialized = JSON.stringify(payload);

  try {
    await put(DATA_BLOB_PATH, serialized, BLOB_WRITE_OPTIONS);
  } catch (err) {
    logError('PUT /api/data primary write failed:', err);
    return jsonResponse({ error: 'Daten konnten nicht gespeichert werden.' }, 500);
  }

  try {
    await put(getDailyBackupPath(), serialized, BLOB_WRITE_OPTIONS);
  } catch (backupErr) {
    logError('PUT /api/data backup write failed:', backupErr);
  }

  return jsonResponse({ ok: true, updatedAt: new Date().toISOString() }, 200);
}
