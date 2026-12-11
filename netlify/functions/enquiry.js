// Netlify Function: receives website enquiries (Contact, Quote and WhatsApp forms) and emails them.
// Settings (Netlify → Project configuration → Environment variables):
//   SMTP_USER   sending Gmail address, e.g. kargatox@gmail.com            (required)
//   SMTP_PASS   Gmail App Password (16 letters, not the normal password)   (required)
//   MAIL_TO     who receives enquiries      (default akhiind66@gmail.com)
//   MAIL_COPY   hidden copy for counting    (default kargatox@gmail.com)
//   SMTP_HOST / SMTP_PORT   only if not Gmail (default smtp.gmail.com : 465)
const nodemailer = require('nodemailer');

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_FILE_TYPES = ['pdf', 'dxf', 'dwg', 'jpg', 'jpeg', 'png'];
const FIELD_LABELS = [
    ['name', 'Name'],
    ['mobile', 'Phone'],
    ['email', 'Email'],
    ['city', 'City'],
    ['service', 'Service'],
    ['message', 'Message / Requirement'],
];

const reply = (statusCode, status, message) => ({
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify({ status, message }),
});

const clean = (value, maxLength = 200) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
const escapeHtml = (text) => text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const parseBody = (event) => {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
    return JSON.parse(raw || '{}');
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
    if (content.length > MAX_FILE_BYTES) throw new Error('Drawing is too large (max 4 MB). Please email it instead.');
    return { filename: name, content };
};

const buildEmail = (enquiry, attachment) => {
    const rows = FIELD_LABELS.filter(([key]) => enquiry[key]);
    const submittedAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const text = rows.map(([key, label]) => `${label}: ${enquiry[key]}`)
        .concat(attachment ? [`Drawing: ${attachment.filename} (attached)`] : [], [`Form: ${enquiry.source}`, `Page: ${enquiry.page}`, `Received: ${submittedAt}`])
        .join('\n');
    const htmlRows = rows.map(([key, label]) =>
        `<tr><th align="left" style="padding:6px 12px;background:#f4f4f4;border:1px solid #ddd">${label}</th>` +
        `<td style="padding:6px 12px;border:1px solid #ddd;white-space:pre-wrap">${escapeHtml(enquiry[key])}</td></tr>`).join('');
    const html = `<p>New enquiry from the Akhilesh Industries website.</p>
<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">${htmlRows}
${attachment ? `<tr><th align="left" style="padding:6px 12px;background:#f4f4f4;border:1px solid #ddd">Drawing</th><td style="padding:6px 12px;border:1px solid #ddd">${escapeHtml(attachment.filename)} (attached)</td></tr>` : ''}
</table>
<p style="color:#666;font-size:12px">Form: ${escapeHtml(enquiry.source)}<br>Page: ${escapeHtml(enquiry.page)}<br>Received: ${submittedAt}</p>`;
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

exports.handler = async (event) => {
    if (event.httpMethod !== 'POST') return reply(405, 'error', 'Method not allowed.');

    let data;
    try {
        data = parseBody(event);
    } catch (error) {
        return reply(400, 'error', 'Invalid request.');
    }

    // Bots fill the hidden fields: pretend success, send nothing.
    if (clean(data.honeypot_field) || clean(data.contact_me_by_fax_only)) return reply(200, 'success', 'Thank you!');

    const enquiry = readEnquiry(data);
    const problem = validationError(enquiry);
    if (problem) return reply(400, 'error', problem);

    let attachment;
    try {
        attachment = readAttachment(data.file);
    } catch (error) {
        return reply(400, 'error', error.message);
    }

    const sender = process.env.SMTP_USER;
    if (!sender || (!process.env.SMTP_PASS && process.env.MAIL_DRY_RUN !== '1')) {
        console.error('Enquiry email not configured: set SMTP_USER and SMTP_PASS in Netlify environment variables.');
        return reply(500, 'error', 'Sorry, the enquiry could not be sent right now. Please call +91 9763494882.');
    }

    const { text, html } = buildEmail(enquiry, attachment);
    try {
        const info = await createTransport().sendMail({
            from: `"Akhilesh Industries Website" <${sender}>`,
            to: process.env.MAIL_TO || 'akhiind66@gmail.com',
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
        return reply(502, 'error', 'Sorry, the enquiry could not be sent right now. Please call +91 9763494882.');
    }

    return reply(200, 'success', 'Thank you! Your enquiry has been sent. We will contact you soon.');
};
