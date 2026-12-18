import fs from 'fs/promises';
import { sql } from './database.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// --- File Storage Paths ---
export const DATA_DIR = process.env.LINGUA_DESKTOP_DATA || path.join(__dirname, '..', 'data');
export const PROJECT_IMAGES_DIR = path.join(DATA_DIR, 'project_images');
export const BACKUPS_DIR = path.join(DATA_DIR, '.backups');

// --- File Names ---
export const PROJECTS_FILE = 'projects.json';
export const PRESETS_FILE = 'presets.json';
export const SETTINGS_FILE = 'settings.json';
export const TRANSLATION_MEMORY_FILE = 'translation_memory.json';

// Files that should get rolling backups on every successful write
const ROLLING_BACKUP_FILES = new Set([
    PROJECTS_FILE,
    PRESETS_FILE,
    SETTINGS_FILE,
]);
const ROLLING_BACKUP_KEEP = 10;

/**
 * Ensure a directory exists, creating it if necessary
 */
export const ensureDir = async (dir) => {
    try {
        await fs.mkdir(dir, { recursive: true });
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
    }
};

/**
 * Keep the last N rolling backups for a file. Best-effort; never throws.
 */
const rotateBackups = async (fileName, content) => {
    try {
        await ensureDir(BACKUPS_DIR);
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const backupPath = path.join(BACKUPS_DIR, `${fileName}.${ts}`);
        const tmpBackupPath = `${backupPath}.tmp`;
        await fs.writeFile(tmpBackupPath, content, 'utf-8');
        await fs.rename(tmpBackupPath, backupPath);

        // Prune old backups for this file
        const entries = await fs.readdir(BACKUPS_DIR);
        const prefix = `${fileName}.`;
        const own = entries
            .filter(e => e.startsWith(prefix))
            .sort(); // ISO timestamps sort lexicographically
        const toRemove = own.slice(0, Math.max(0, own.length - ROLLING_BACKUP_KEEP));
        await Promise.all(
            toRemove.map(name =>
                fs.unlink(path.join(BACKUPS_DIR, name)).catch(() => {})
            )
        );
    } catch (e) {
        console.warn(`[backup] Failed to rotate backup for ${fileName}:`, e.message);
    }
};

/**
 * Legacy route names map to tables in the Rust SQLite worker.
 * @param {string} fileName
 * @param {object} [defaultValue]
 */
export const readData = async (fileName, defaultValue = []) =>
    await sql('get', { table: path.basename(fileName, '.json') }) ?? defaultValue;

/**
 * Commit to SQLite first, then keep the existing rolling recovery copies.
 */
export const writeData = async (fileName, data) => {
    await sql('set', { table: path.basename(fileName, '.json'), value: data });
    if (ROLLING_BACKUP_FILES.has(fileName)) void rotateBackups(fileName, JSON.stringify(data));
};

// SSRF guard. The user-supplied `openaiEndpoint` is fetched server-side, so a
// malicious or careless value could target internal infrastructure
// (cloud metadata, localhost, RFC1918, link-local). We only allow http(s) and
// reject hostnames that look private/loopback/link-local.
const PRIVATE_HOST_PATTERNS = [
    /^localhost$/i,
    /^127\./,
    /^0\./,
    /^10\./,
    /^192\.168\./,
    /^172\.(1[6-9]|2\d|3[01])\./,
    /^169\.254\./,            // link-local / cloud metadata (AWS/GCP/Azure all use 169.254.169.254)
    /^::1$/,
    /^fe80:/i,
    /^fc[0-9a-f]{2}:/i,       // IPv6 ULA
    /^fd[0-9a-f]{2}:/i,       // IPv6 ULA
];

export const validateExternalEndpoint = (raw) => {
    if (!raw || typeof raw !== 'string') {
        return { ok: false, error: 'Endpoint URL is missing.' };
    }
    let url;
    try {
        url = new URL(raw);
    } catch {
        return { ok: false, error: 'Invalid endpoint URL.' };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return { ok: false, error: `Endpoint protocol "${url.protocol}" is not allowed.` };
    }
    const host = url.hostname;
    if (!host) {
        return { ok: false, error: 'Endpoint URL has no host.' };
    }
    for (const pat of PRIVATE_HOST_PATTERNS) {
        if (pat.test(host)) {
            return { ok: false, error: `Endpoint host "${host}" is not allowed (private/loopback range).` };
        }
    }
    return { ok: true };
};
