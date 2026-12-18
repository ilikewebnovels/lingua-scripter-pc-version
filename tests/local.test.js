import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { localRequests } from '../server/localRequests.js';
import chapters from '../server/chapters.js';
import { CHAPTERS_DIR } from '../server/utils.js';

function check(headers) {
    const output = {};
    localRequests({ headers, path: '/api/projects' }, {
        set(key, value) {
            if (typeof key === 'string') output[key] = value;
            else Object.assign(output, key);
        },
        sendStatus(code) { output.status = code; },
    }, () => { output.status = 200; });
    return output;
}

test('local browser and Vite requests receive uncached API responses', () => {
    for (const headers of [
        { host: 'localhost:3001' },
        { host: 'localhost:3001', origin: 'http://localhost:3001' },
        { host: '127.0.0.1:3001', origin: 'http://localhost:5173' },
    ]) {
        const result = check(headers);
        assert.equal(result.status, 200);
        assert.equal(result['Cache-Control'], 'no-store');
        assert.equal(result['X-Content-Type-Options'], 'nosniff');
    }
});

test('reject unexpected hosts, origins and cross-site requests', () => {
    for (const headers of [
        { host: 'example.org' },
        { host: 'localhost:3001', origin: 'https://example.org' },
        { host: 'localhost:3001', origin: 'null' },
        { host: 'localhost:3001', 'sec-fetch-site': 'cross-site' },
    ]) assert.equal(check(headers).status, 403);
});

test('project-scoped chapter save reads one file and preserves sibling chapters', async t => {
    const file = path.join(CHAPTERS_DIR, 'book.json');
    const sibling = { projectId: 'book', id: 'two', title: 'Second' };
    const reads = [];
    let saved;
    t.mock.method(fs, 'readdir', async () => assert.fail('Unexpected directory scan'));
    t.mock.method(fs, 'mkdir', async () => {});
    t.mock.method(fs, 'readFile', async name => {
        reads.push(name);
        return JSON.stringify([{ projectId: 'book', id: 'one' }, sibling]);
    });
    t.mock.method(fs, 'writeFile', async (name, text) => {
        assert.equal(name, `${file}.tmp`);
        saved = JSON.parse(text);
    });
    t.mock.method(fs, 'rename', async (from, to) => {
        assert.equal(from, `${file}.tmp`);
        assert.equal(to, file);
    });
    const app = express();
    app.use(express.json(), chapters);
    const server = app.listen(0, '127.0.0.1');
    t.after(() => server.close());
    await once(server, 'listening');
    const response = await fetch(`http://127.0.0.1:${server.address().port}/one`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: 'book', translatedText: 'Hello' }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(reads, [file]);
    assert.equal(saved[0].translatedText, 'Hello');
    assert.deepEqual(saved[1], sibling);

    const sync = versions => fetch(`http://127.0.0.1:${server.address().port}/sync/book`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versions, chapters: saved.map((c, i) => ({
            ...c, createdAt: 1, updatedAt: 3, chapterNumber: i + 1, title: 'Title',
            originalText: 'Original', translatedText: 'Updated',
        })) }),
    });
    t.mock.method(fs, 'readFile', async () => JSON.stringify(saved.map(c => ({ ...c, updatedAt: 2 }))));
    assert.equal((await sync([])).status, 409);
    assert.equal((await sync([['one', 2], ['two', 2]])).status, 200);
    assert.equal(saved[1].translatedText, 'Updated');
});
