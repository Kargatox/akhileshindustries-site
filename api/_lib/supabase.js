// Minimal server-side Supabase client (REST), used by the Vercel Serverless Functions.
// Settings (Vercel → Project → Settings → Environment Variables):
//   SUPABASE_URL           e.g. https://abcd1234.supabase.co
//   SUPABASE_SERVICE_KEY   the "service_role" secret key (server only – never put it in a web page)
const config = () => ({
    url: (process.env.SUPABASE_URL || '').replace(/\/+$/, ''),
    key: process.env.SUPABASE_SERVICE_KEY || '',
});

const isConfigured = () => Boolean(config().url && config().key);

const request = async (path, { method = 'GET', body, headers = {} } = {}) => {
    const { url, key } = config();
    const response = await fetch(`${url}${path}`, {
        method,
        // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys only in apikey.
        headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), ...headers },
        body,
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]} failed (${response.status}): ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
};

// Inserts one row and returns it.
const insert = async (table, row) => {
    const rows = await request(`/rest/v1/${table}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify(row),
    });
    return rows[0];
};

const update = (table, id, changes) => request(`/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(changes),
});

const select = (table, query) => request(`/rest/v1/${table}?${query}`);

const uploadFile = (bucket, objectPath, content, contentType) => request(
    `/storage/v1/object/${bucket}/${objectPath.split('/').map(encodeURIComponent).join('/')}`,
    { method: 'POST', headers: { 'Content-Type': contentType || 'application/octet-stream', 'x-upsert': 'true' }, body: content },
);

module.exports = { isConfigured, insert, update, select, uploadFile };
