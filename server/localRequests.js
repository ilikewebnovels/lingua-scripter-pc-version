// Vite proxies requests with the backend Host and the browser's original Origin.
const hosts = new Set(['localhost:3001', '127.0.0.1:3001']);
const origins = new Set(['localhost', '127.0.0.1'].flatMap(host =>
    [3001, 5173, 4173].map(port => `http://${host}:${port}`)
));

export function localRequests(req, res, next) {
    const { host, origin } = req.headers;
    res.set({
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
    });
    if (!hosts.has(host) || (origin !== undefined && !origins.has(origin)) ||
        req.headers['sec-fetch-site'] === 'cross-site') {
        return res.sendStatus(403);
    }
    if (req.path === '/api' || req.path.startsWith('/api/')) {
        res.set('Cache-Control', 'no-store');
    }
    next();
}
