import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { createHash, X509Certificate } from 'node:crypto';
import { listenBook } from '../server/wireless.js';

test('temporary TLS session pins its certificate and serves just the selected book', async t => {
    const { server, pair, cert } = await listenBook('127.0.0.1', 'novel', async id => ({ id }), 0);
    t.after(() => server.close());
    const [host, pin, token] = pair.split('/');
    assert.equal(createHash('sha256').update(new X509Certificate(cert).raw).digest('base64url'), pin);
    const response = await new Promise((resolve, reject) => {
        const request = https.request({ host, port: server.address().port, ca: cert, path: '/book', method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } }, res => {
            let text = '';
            res.on('data', chunk => { text += chunk; });
            res.on('end', () => resolve(text));
        });
        request.on('error', reject); request.end('{}');
    });
    assert.deepEqual(JSON.parse(response), { id: 'novel' });
});
