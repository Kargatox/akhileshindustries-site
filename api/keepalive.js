// Vercel Cron Job (daily, see vercel.json "crons"): a tiny database read so the
// free Supabase project is never paused for inactivity, even in weeks with no enquiries.
const db = require('./_lib/supabase');

module.exports = async (req, res) => {
    // Vercel sends this header automatically when CRON_SECRET is set in the project's env vars; verify it if present.
    if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
        return res.status(401).send('Unauthorized');
    }
    if (!db.isConfigured()) return res.status(200).send('CRM not configured');
    try {
        await db.select('leads', 'select=id&limit=1');
        return res.status(200).send('ok');
    } catch (error) {
        console.error('Keep-alive failed:', error.message);
        return res.status(500).send('failed');
    }
};
