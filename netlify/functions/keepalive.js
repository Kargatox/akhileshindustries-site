// Scheduled Netlify Function (daily, set in netlify.toml): a tiny database read so the
// free Supabase project is never paused for inactivity, even in weeks with no enquiries.
const db = require('../lib/supabase');

exports.handler = async () => {
    if (!db.isConfigured()) return { statusCode: 200, body: 'CRM not configured' };
    try {
        await db.select('leads', 'select=id&limit=1');
        return { statusCode: 200, body: 'ok' };
    } catch (error) {
        console.error('Keep-alive failed:', error.message);
        return { statusCode: 500, body: 'failed' };
    }
};
