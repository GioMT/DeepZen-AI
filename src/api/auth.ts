import * as crypto from 'crypto';

// ── GLM JWT Auth ───────────────────────────────────────

export function generateGLMToken(apiKey: string): string {
    const [id, secret] = apiKey.split('.');
    if (!id || !secret) {
        throw new Error('Invalid GLM API key format. Expected "id.secret"');
    }

    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({
        alg: 'HS256', typ: 'JWT', sign_type: 'SIGN',
    })).toString('base64url');

    const payload = Buffer.from(JSON.stringify({
        api_key: id,
        exp: now + 3600,    // 1 hour expiry
        timestamp: now,
    })).toString('base64url');

    const signature = crypto
        .createHmac('sha256', Buffer.from(secret, 'utf-8'))
        .update(`${header}.${payload}`)
        .digest('base64url');

    return `${header}.${payload}.${signature}`;
}
