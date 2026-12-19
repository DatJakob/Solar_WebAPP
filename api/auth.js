import {
  clearSessionCookie,
  createSessionCookie,
  isAuthenticated,
  isAuthRequired,
  verifyPassword,
} from './_auth.js';

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function logError(label, err) {
  console.error(label, err?.name || 'Error', err?.message || 'Unbekannter Fehler');
}

export async function GET(request) {
  try {
    const authRequired = isAuthRequired();
    const authenticated = isAuthenticated(request);
    return jsonResponse({ authRequired, authenticated }, 200);
  } catch (err) {
    logError('GET /api/auth failed:', err);
    return jsonResponse({ error: 'Interner Serverfehler.' }, 500);
  }
}

export async function POST(request) {
  try {
    if (!isAuthRequired()) {
      return jsonResponse({ authRequired: false, authenticated: true }, 200);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Falsches Passwort.' }, 401);
    }

    const password = body && typeof body === 'object' ? body.password : undefined;
    if (!verifyPassword(password)) {
      return jsonResponse({ error: 'Falsches Passwort.' }, 401);
    }

    return jsonResponse(
      { authRequired: true, authenticated: true },
      200,
      { 'Set-Cookie': createSessionCookie(request) },
    );
  } catch (err) {
    logError('POST /api/auth failed:', err);
    return jsonResponse({ error: 'Interner Serverfehler.' }, 500);
  }
}

export async function DELETE(request) {
  try {
    const authRequired = isAuthRequired();
    return jsonResponse(
      { authRequired, authenticated: !authRequired },
      200,
      { 'Set-Cookie': clearSessionCookie(request) },
    );
  } catch (err) {
    logError('DELETE /api/auth failed:', err);
    return jsonResponse({ error: 'Interner Serverfehler.' }, 500);
  }
}
