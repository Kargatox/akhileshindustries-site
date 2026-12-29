// Vercel Serverless Function: receives website enquiries (Contact, Quote, WhatsApp and Careers forms),
// saves each one as a lead in the CRM (Supabase) and emails it.
// Settings (Vercel → Project → Settings → Environment Variables):
//   SMTP_USER   sending Gmail address, e.g. kargatox@gmail.com            (required for email)
//   SMTP_PASS   Gmail App Password (16 letters, not the normal password)   (required for email)
//   MAIL_TO     who receives enquiries, comma-separated (default akhiind66@gmail.com, enquiry@akhileshindustries.com)
//   MAIL_COPY   hidden copy for counting    (default kargatox@gmail.com)
//   SMTP_HOST / SMTP_PORT   only if not Gmail (default smtp.gmail.com : 465)
//   SUPABASE_URL / SUPABASE_SERVICE_KEY   CRM database (see api/_lib/supabase.js); optional
//   SITE_URL    for the "Open in admin" link (default https://www.akhileshindustries.com)
// An enquiry counts as received if it was saved OR emailed, so one failing never loses a lead.
// Reached at /api/enquiry; a vercel.json rewrite keeps the old /.netlify/functions/enquiry URL working too.
const nodemailer = require('nodemailer');
const db = require('./_lib/supabase');

// Kept under Vercel's ~4.5 MB function request-body limit once the file is base64-encoded (4 MB raw was too close to it).
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const ALLOWED_FILE_TYPES = ['pdf', 'dxf', 'dwg', 'jpg', 'jpeg', 'png'];
const FIELD_LABELS = [
    ['name', 'Name'],
    ['mobile', 'Phone'],
    ['email', 'Email'],
    ['city', 'City'],
    ['service', 'Service'],
    ['message', 'Message / Requirement'],
];

const clean = (value, maxLength = 200) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
const escapeHtml = (text) => text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

// Vercel parses a JSON body into req.body automatically; fall back to parsing it ourselves if it arrived as text.
const parseBody = (req) => {
    if (req.body && typeof req.body === 'object') return req.body;
    try {
        return JSON.parse(req.body || '{}');
    } catch (error) {
        return null;
    }
};

const readEnquiry = (data) => ({
    name: clean(data.name, 100),
    mobile: clean(data.mobile_no || data.mobile_number, 20),
    email: clean(data.email_id || data.email, 120),
    city: clean(data.city, 80),
    service: clean(data.service, 150),
    message: String(data.message || '').trim().slice(0, 3000),
    source: clean(data.source || 'Website', 150),
    page: clean(data.page, 300),
});

const validationError = (enquiry) => {
    if (!enquiry.name) return 'Please enter your name.';
    if (!/^[0-9+ ]{6,15}$/.test(enquiry.mobile)) return 'Please enter a valid phone number (6-15 digits).';
    if (enquiry.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(enquiry.email)) return 'Please enter a valid email address.';
    return '';
};

const readAttachment = (file) => {
    if (!file || !file.content) return null;
    const name = clean(file.name, 120).replace(/[^\w.\- ]/g, '_') || 'drawing';
    const extension = name.split('.').pop().toLowerCase();
    if (!ALLOWED_FILE_TYPES.includes(extension)) throw new Error('Drawing must be PDF, DXF, DWG, JPG or PNG.');
    const content = Buffer.from(file.content, 'base64');
    if (content.length > MAX_FILE_BYTES) throw new Error('Drawing is too large (max 3 MB). Please email it instead.');
    return { filename: name, content };
};

const CONTENT_TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

// Saves the lead (and drawing) in the CRM. Returns the lead id, or null if the CRM is off or failed.
const saveLead = async (enquiry, attachment) => {
    if (!db.isConfigured()) return null;
    try {
        const lead = await db.insert('leads', {
            name: enquiry.name,
            phone: enquiry.mobile,
            email: enquiry.email || null,
            city: enquiry.city || null,
            service: enquiry.service || null,
            message: enquiry.message || null,
            source: enquiry.source,
            page: enquiry.page || null,
        });
        if (attachment) {
            try {
                const drawingPath = `${lead.id}/${attachment.filename}`;
                const extension = attachment.filename.split('.').pop().toLowerCase();
                await db.uploadFile('drawings', drawingPath, attachment.content, CONTENT_TYPES[extension]);
                await db.update('leads', lead.id, { drawing_path: drawingPath });
            } catch (error) {
                console.error('Lead saved, drawing upload failed:', error.message); // still attached to the email
            }
        }
        return lead.id;
    } catch (error) {
        console.error('Saving lead failed:', error.message);
        return null;
    }
};

const adminLink = (leadId) => `${(process.env.SITE_URL || 'https://www.akhileshindustries.com').replace(/\/+$/, '')}/admin/#/leads/${leadId}`;

const buildEmail = (enquiry, attachment, leadId) => {
    const rows = FIELD_LABELS.filter(([key]) => enquiry[key]);
    const submittedAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const text = rows.map(([key, label]) => `${label}: ${enquiry[key]}`)
        .concat(attachment ? [`Drawing: ${attachment.filename} (attached)`] : [], [`Form: ${enquiry.source}`, `Page: ${enquiry.page}`, `Received: ${submittedAt}`],
            leadId ? [`Open in admin: ${adminLink(leadId)}`] : [])
        .join('\n');
    const htmlRows = rows.map(([key, label]) =>
        `<tr><th align="left" style="padding:6px 12px;background:#f4f4f4;border:1px solid #ddd">${label}</th>` +
        `<td style="padding:6px 12px;border:1px solid #ddd;white-space:pre-wrap">${escapeHtml(enquiry[key])}</td></tr>`).join('');
    const html = `<p>New enquiry from the Akhilesh Industries website.</p>
<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">${htmlRows}
${attachment ? `<tr><th align="left" style="padding:6px 12px;background:#f4f4f4;border:1px solid #ddd">Drawing</th><td style="padding:6px 12px;border:1px solid #ddd">${escapeHtml(attachment.filename)} (attached)</td></tr>` : ''}
</table>
<p style="color:#666;font-size:12px">Form: ${escapeHtml(enquiry.source)}<br>Page: ${escapeHtml(enquiry.page)}<br>Received: ${submittedAt}</p>
${leadId ? `<p><a href="${adminLink(leadId)}" style="display:inline-block;padding:8px 16px;background:#f4b400;color:#111;text-decoration:none;border-radius:4px;font-family:Arial,sans-serif">Open lead in admin panel</a></p>` : ''}`;
    return { text, html };
};

const createTransport = () => {
    if (process.env.MAIL_DRY_RUN === '1') return nodemailer.createTransport({ jsonTransport: true }); // local testing only
    const port = Number(process.env.SMTP_PORT || 465);
    return nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port,
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
};

// Returns true if the email was sent.
const sendEmail = async (enquiry, attachment, leadId) => {
    const sender = process.env.SMTP_USER;
    if (!sender || (!process.env.SMTP_PASS && process.env.MAIL_DRY_RUN !== '1')) {
        console.error('Enquiry email not configured: set SMTP_USER and SMTP_PASS in Vercel environment variables.');
        return false;
    }

    const { text, html } = buildEmail(enquiry, attachment, leadId);
    try {
        const info = await createTransport().sendMail({
            from: `"Akhilesh Industries Website" <${sender}>`,
            to: process.env.MAIL_TO || 'akhiind66@gmail.com, enquiry@akhileshindustries.com',
            bcc: process.env.MAIL_COPY || 'kargatox@gmail.com',
            replyTo: enquiry.email ? `"${enquiry.name.replace(/"/g, '')}" <${enquiry.email}>` : undefined,
            subject: `Website Enquiry – ${enquiry.source} – ${enquiry.name}`,
            text,
            html,
            attachments: attachment ? [attachment] : [],
        });
        if (process.env.MAIL_DRY_RUN === '1') console.log('DRY RUN email:', info.message);
    } catch (error) {
        console.error('Enquiry email failed:', error.message);
        return false;
    }
    return true;
};

module.exports = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') return res.status(405).json({ status: 'error', message: 'Method not allowed.' });

    const data = parseBody(req);
    if (!data) return res.status(400).json({ status: 'error', message: 'Invalid request.' });

    // Bots fill the hidden fields: pretend success, send nothing.
    if (clean(data.honeypot_field) || clean(data.contact_me_by_fax_only)) return res.status(200).json({ status: 'success', message: 'Thank you!' });

    const enquiry = readEnquiry(data);
    const problem = validationError(enquiry);
    if (problem) return res.status(400).json({ status: 'error', message: problem });

    let attachment;
    try {
        attachment = readAttachment(data.file);
    } catch (error) {
        return res.status(400).json({ status: 'error', message: error.message });
    }

    const leadId = await saveLead(enquiry, attachment);
    const emailed = await sendEmail(enquiry, attachment, leadId);

    if (!leadId && !emailed) return res.status(502).json({ status: 'error', message: 'Sorry, the enquiry could not be sent right now. Please call +91 9763494882.' });
    return res.status(200).json({ status: 'success', message: 'Thank you! Your enquiry has been sent. We will contact you soon.' });
};
