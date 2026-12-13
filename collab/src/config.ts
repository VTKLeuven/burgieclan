export interface CollabConfig {
    /** Port the websocket and health endpoint listen on. */
    port: number;
    /** Base URL of the Symfony backend, reached server to server (e.g. http://backend:8000). */
    backendUrl: string;
    /** Shared with Symfony: verifies collab tokens and signs load/store calls. */
    secret: string;
    /** Wait this long after the last edit before storing (ms). */
    debounce: number;
    /** Store at least this often while edits keep coming in (ms). */
    maxDebounce: number;
}

/** HS256 needs a key of at least 256 bits; Symfony enforces the same minimum. */
export const MIN_SECRET_BYTES = 32;

function parseIntEnv(value: string | undefined, fallback: number, name: string, min: number, max?: number): number {
    if (value === undefined || value.trim() === '') {
        return fallback;
    }
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < min || (max !== undefined && parsed > max)) {
        throw new Error(`${name} must be an integer${max !== undefined ? ` between ${min} and ${max}` : ` >= ${min}`}`);
    }
    return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): CollabConfig {
    const secret = env.COLLAB_SECRET ?? '';
    if (Buffer.byteLength(secret) < MIN_SECRET_BYTES) {
        throw new Error(`COLLAB_SECRET must be at least ${MIN_SECRET_BYTES} bytes (generate one with: openssl rand -hex 32)`);
    }

    const backendUrl = env.BACKEND_URL;
    if (!backendUrl) {
        throw new Error('BACKEND_URL is required, e.g. http://backend:8000');
    }

    const port = parseIntEnv(env.PORT, 1234, 'PORT', 1, 65535);
    const debounce = parseIntEnv(env.STORE_DEBOUNCE_MS, 2000, 'STORE_DEBOUNCE_MS', 0);
    const maxDebounce = parseIntEnv(env.STORE_MAX_DEBOUNCE_MS, 10000, 'STORE_MAX_DEBOUNCE_MS', debounce);

    return {
        port,
        backendUrl: backendUrl.replace(/\/+$/, ''),
        secret,
        debounce,
        maxDebounce,
    };
}
