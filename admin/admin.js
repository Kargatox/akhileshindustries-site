/* Akhilesh Industries admin panel: login, dashboard, leads CRM.
 * Data lives in Supabase; access is enforced by database security rules (public.is_admin()),
 * so this page can only show what the signed-in admin is allowed to read. */
(function () {
    'use strict';

    var STATUSES = ['new', 'contacted', 'quoted', 'won', 'lost', 'spam'];
    var OPEN_STATUSES = ['new', 'contacted', 'quoted'];
    var PAGE_SIZE = 25;
    var config = window.ADMIN_CONFIG || {};
    var $ = function (selector, root) { return (root || document).querySelector(selector); };
    var view = $('#view');
    var sb = null;
    var currentUser = null;
    var extraRoutes = {}; // screens added by other admin scripts (content.js: gallery, blog)

    // ── Helpers ────────────────────────────────────────────────────────────
    var esc = function (value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    };
    var cap = function (text) { return text.charAt(0).toUpperCase() + text.slice(1); };
    var badge = function (status) { return '<span class="badge ' + esc(status) + '">' + esc(cap(status)) + '</span>'; };
    var formatDate = function (iso, withTime) {
        if (!iso) return '';
        var options = { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' };
        if (withTime) { options.hour = '2-digit'; options.minute = '2-digit'; }
        return new Date(iso).toLocaleString('en-IN', options);
    };
    var todayIso = function () { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); };
    var sourceGroup = function (source) { return String(source || 'Website').split(' – ')[0]; };
    var digits = function (phone) { return String(phone || '').replace(/\D/g, ''); };
    var whatsappNumber = function (phone) { var d = digits(phone); return d.length === 10 ? '91' + d : d; };

    var toast = function (message, isError) {
        var box = $('#toast');
        box.textContent = message;
        box.className = 'toast' + (isError ? ' error' : '');
        box.hidden = false;
        clearTimeout(toast.timer);
        toast.timer = setTimeout(function () { box.hidden = true; }, 3500);
    };
    var fail = function (error) {
        console.error(error);
        toast(error && error.message ? error.message : 'Something went wrong.', true);
    };
    var busy = function (button, isBusy) { if (button) button.disabled = isBusy; };

    // ── Auth ───────────────────────────────────────────────────────────────
    var authMessage = function (text, kind) {
        var box = $('#auth-message');
        box.textContent = text || '';
        box.className = 'message' + (kind ? ' ' + kind : '');
    };
    var showAuthForm = function (id) {
        ['login-form', 'forgot-form', 'newpass-form'].forEach(function (formId) { $('#' + formId).hidden = formId !== id; });
        authMessage('');
    };
    var showAuth = function (formId) {
        $('#app').hidden = true;
        $('#auth-screen').hidden = false;
        showAuthForm(formId || 'login-form');
    };

    var enterApp = async function (user) {
        // Signed in is not enough: the email must be in the admins list.
        var check = await sb.from('admins').select('email').limit(1);
        if (check.error || !check.data.length) {
            await sb.auth.signOut();
            showAuth();
            authMessage('This account does not have admin access.', 'error');
            return;
        }
        currentUser = user;
        $('#user-email').textContent = user.email;
        $('#auth-screen').hidden = true;
        $('#app').hidden = false;
        route();
    };

    var bindAuthForms = function () {
        document.querySelectorAll('[data-show]').forEach(function (button) {
            button.addEventListener('click', function () { showAuthForm(button.getAttribute('data-show')); });
        });

        $('#login-form').addEventListener('submit', async function (event) {
            event.preventDefault();
            var form = event.target, button = form.querySelector('button[type=submit]');
            busy(button, true); authMessage('Signing in…');
            var result = await sb.auth.signInWithPassword({ email: form.email.value.trim(), password: form.password.value });
            busy(button, false);
            if (result.error) return authMessage(result.error.message === 'Invalid login credentials' ? 'Wrong email or password.' : result.error.message, 'error');
            form.password.value = '';
            enterApp(result.data.user);
        });

        $('#forgot-form').addEventListener('submit', async function (event) {
            event.preventDefault();
            var form = event.target, button = form.querySelector('button[type=submit]');
            busy(button, true);
            var result = await sb.auth.resetPasswordForEmail(form.email.value.trim(), { redirectTo: location.origin + location.pathname });
            busy(button, false);
            if (result.error) return authMessage(result.error.message, 'error');
            authMessage('If that email is an admin, a reset link is on its way. Check your inbox.', 'ok');
        });

        $('#newpass-form').addEventListener('submit', async function (event) {
            event.preventDefault();
            var form = event.target, button = form.querySelector('button[type=submit]');
            busy(button, true);
            var result = await sb.auth.updateUser({ password: form.password.value });
            busy(button, false);
            if (result.error) return authMessage(result.error.message, 'error');
            form.password.value = '';
            toast('Password updated.');
            enterApp(result.data.user);
        });

        $('#logout').addEventListener('click', async function () {
            await sb.auth.signOut();
            currentUser = null;
            location.hash = '';
            showAuth();
        });
    };

    // ── Router ─────────────────────────────────────────────────────────────
    var route = function () {
        if (!currentUser) return;
        var hash = location.hash.indexOf('#/') === 0 ? location.hash.slice(2) : 'dashboard';
        var parts = hash.split('?')[0].split('/');
        document.querySelectorAll('[data-nav]').forEach(function (link) {
            link.classList.toggle('active', link.getAttribute('data-nav') === parts[0]);
        });
        window.scrollTo(0, 0);
        view.innerHTML = '<div class="loading">Loading…</div>';
        if (parts[0] === 'leads' && parts[1]) return renderLead(parts[1]).catch(fail);
        if (parts[0] === 'leads') return renderLeads().catch(fail);
        if (extraRoutes[parts[0]]) return extraRoutes[parts[0]](parts.slice(1)).catch(fail);
        renderDashboard().catch(fail);
    };

    // ── Dashboard ──────────────────────────────────────────────────────────
    var monthKey = function (date) { return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7); };

    var renderDashboard = async function () {
        var start = new Date(); start.setMonth(start.getMonth() - 11); start.setDate(1); start.setHours(0, 0, 0, 0);
        var recent = await sb.from('leads').select('id,name,created_at,source,status,follow_up_on')
            .gte('created_at', start.toISOString()).neq('status', 'spam').order('created_at', { ascending: false }).limit(5000);
        if (recent.error) throw recent.error;
        var due = await sb.from('leads').select('id,name,phone,follow_up_on,status,source')
            .lte('follow_up_on', todayIso()).in('status', OPEN_STATUSES).order('follow_up_on').limit(20);
        if (due.error) throw due.error;
        var openCount = await sb.from('leads').select('id', { count: 'exact', head: true }).in('status', OPEN_STATUSES);
        if (openCount.error) throw openCount.error;

        var leads = recent.data;
        var now = new Date();
        var thisMonth = monthKey(now);
        var last = new Date(now.getFullYear(), now.getMonth() - 1, 15);
        var lastMonth = monthKey(last);

        var months = [];
        for (var i = 11; i >= 0; i--) {
            var d = new Date(now.getFullYear(), now.getMonth() - i, 15);
            months.push({ key: monthKey(d), label: d.toLocaleDateString('en-IN', { month: 'short' }), year: d.getFullYear(), count: 0 });
        }
        var byMonth = {}; months.forEach(function (m) { byMonth[m.key] = m; });
        var bySource = {}, byStatus = {}, wonThisMonth = 0;
        leads.forEach(function (lead) {
            var key = monthKey(new Date(lead.created_at));
            if (byMonth[key]) byMonth[key].count++;
            if (key === thisMonth) {
                var group = sourceGroup(lead.source);
                bySource[group] = (bySource[group] || 0) + 1;
                if (lead.status === 'won') wonThisMonth++;
            }
            byStatus[lead.status] = (byStatus[lead.status] || 0) + 1;
        });
        var countThis = byMonth[thisMonth].count, countLast = byMonth[lastMonth] ? byMonth[lastMonth].count : 0;
        var change = countLast ? Math.round((countThis - countLast) / countLast * 100) : null;
        var peak = Math.max.apply(null, months.map(function (m) { return m.count; }).concat([1]));
        var peakIndex = months.map(function (m) { return m.count; }).lastIndexOf(peak);

        var breakdown = function (map, labeller) {
            var entries = Object.keys(map).map(function (k) { return [k, map[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
            if (!entries.length) return '<p class="muted">No leads yet.</p>';
            var max = entries[0][1];
            return '<div class="rows">' + entries.map(function (e) {
                return '<div class="row"><span>' + labeller(e[0]) + '</span><b>' + e[1] + '</b>' +
                    '<div class="track"><div class="fill" style="width:' + Math.round(e[1] / max * 100) + '%"></div></div></div>';
            }).join('') + '</div>';
        };

        view.innerHTML =
            '<div class="page-head"><h1>Dashboard</h1><a class="btn btn-primary" href="#/leads">View all leads</a></div>' +
            '<section class="grid grid-4">' +
                stat('Leads this month', countThis, change === null ? '' : (change >= 0 ? '+' : '') + change + '% vs last month') +
                stat('Leads last month', countLast, last.toLocaleDateString('en-IN', { month: 'long' })) +
                stat('Open leads', openCount.count || 0, 'New, contacted or quoted') +
                stat('Won this month', wonThisMonth, '') +
            '</section>' +
            '<section class="grid grid-main" style="margin-top:16px">' +
                '<div class="card"><h2>Leads per month</h2><p class="muted" style="margin-top:-8px">Last 12 months, spam excluded</p>' +
                    '<div class="chart" role="img" aria-label="Leads per month: ' + esc(months.map(function (m) { return m.label + ' ' + m.count; }).join(', ')) + '">' +
                    months.map(function (m, index) {
                        var h = Math.round(m.count / peak * 100);
                        var cls = 'col' + (m.key === thisMonth ? ' current' : '') + (index === peakIndex && m.count ? ' peak' : '');
                        return '<div class="' + cls + '" style="--h:' + h + '%" title="' + esc(m.label + ' ' + m.year + ': ' + m.count + ' leads') + '">' +
                            '<span class="tip">' + m.count + '</span><div class="bar" style="height:' + h + '%"></div></div>';
                    }).join('') + '</div>' +
                    '<div class="chart-axis">' + months.map(function (m) { return '<span>' + esc(m.label) + '</span>'; }).join('') + '</div>' +
                '</div>' +
                '<div class="grid">' +
                    '<div class="card"><h2>This month by form</h2>' + breakdown(bySource, esc) + '</div>' +
                    '<div class="card"><h2>By status (12 months)</h2>' + breakdown(byStatus, badge) + '</div>' +
                '</div>' +
            '</section>' +
            '<section class="grid grid-2" style="margin-top:16px">' +
                '<div class="card"><h2>Follow-ups due</h2>' + leadList(due.data, function (lead) {
                    var overdue = lead.follow_up_on < todayIso();
                    return '<span class="' + (overdue ? 'overdue' : '') + '">' + (overdue ? 'Overdue · ' : 'Today · ') + esc(formatDate(lead.follow_up_on)) + '</span>';
                }, 'No follow-ups due. 🎉') + '</div>' +
                '<div class="card"><h2>Latest leads</h2>' + leadList(leads.slice(0, 6), function (lead) {
                    return esc(formatDate(lead.created_at, true)) + ' · ' + esc(sourceGroup(lead.source));
                }, 'No leads yet.') + '</div>' +
            '</section>';
    };

    var stat = function (label, value, sub) {
        return '<div class="card stat"><div class="label">' + esc(label) + '</div><div class="value">' + esc(value) + '</div>' +
            '<div class="sub">' + esc(sub) + '</div></div>';
    };

    var leadList = function (leads, meta, emptyText) {
        if (!leads.length) return '<p class="muted">' + esc(emptyText) + '</p>';
        return '<div class="table-wrap"><table><tbody>' + leads.map(function (lead) {
            return '<tr data-href="#/leads/' + esc(lead.id) + '"><td><b>' + esc(lead.name) + '</b><div class="small">' + meta(lead) + '</div></td>' +
                '<td style="text-align:right">' + badge(lead.status) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    };

    // ── Leads list ─────────────────────────────────────────────────────────
    var readFilters = function () {
        var params = new URLSearchParams(location.hash.split('?')[1] || '');
        return {
            q: params.get('q') || '', status: params.get('status') || '', source: params.get('source') || '',
            from: params.get('from') || '', to: params.get('to') || '', page: Math.max(1, Number(params.get('page')) || 1),
        };
    };
    var writeFilters = function (filters) {
        var params = new URLSearchParams();
        Object.keys(filters).forEach(function (key) { if (filters[key] && !(key === 'page' && filters[key] === 1)) params.set(key, filters[key]); });
        var query = params.toString();
        location.hash = '#/leads' + (query ? '?' + query : '');
    };

    var leadsQuery = function (filters, columns, options) {
        var query = sb.from('leads').select(columns, options).order('created_at', { ascending: false });
        if (filters.status) query = query.eq('status', filters.status);
        else query = query.neq('status', 'spam');
        if (filters.source) query = query.ilike('source', filters.source + '%');
        if (filters.from) query = query.gte('created_at', new Date(filters.from + 'T00:00:00+05:30').toISOString());
        if (filters.to) query = query.lte('created_at', new Date(filters.to + 'T23:59:59+05:30').toISOString());
        if (filters.q) {
            var term = filters.q.replace(/[%,()*]/g, ' ').trim();
            if (term) query = query.or('name.ilike.%' + term + '%,phone.ilike.%' + term + '%,email.ilike.%' + term + '%,city.ilike.%' + term + '%');
        }
        return query;
    };

    var renderLeads = async function () {
        var filters = readFilters();
        var from = (filters.page - 1) * PAGE_SIZE;
        var result = await leadsQuery(filters, 'id,created_at,name,phone,email,city,source,status,follow_up_on,assigned_to', { count: 'exact' })
            .range(from, from + PAGE_SIZE - 1);
        if (result.error) throw result.error;
        var total = result.count || 0, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        var today = todayIso();

        var options = function (values, selected, allLabel) {
            return '<option value="">' + esc(allLabel) + '</option>' + values.map(function (v) {
                return '<option value="' + esc(v) + '"' + (v === selected ? ' selected' : '') + '>' + esc(cap(v)) + '</option>';
            }).join('');
        };

        view.innerHTML =
            '<div class="page-head"><h1>Leads <span class="muted" style="font-size:16px;font-weight:500">' + total + '</span></h1>' +
                '<button id="export" class="btn btn-ghost">Export CSV</button></div>' +
            '<form id="filters" class="filters card">' +
                '<label class="search">Search<input type="search" name="q" placeholder="Name, phone, email or city" value="' + esc(filters.q) + '"></label>' +
                '<label>Status<select name="status">' + options(STATUSES, filters.status, 'All (no spam)') + '</select></label>' +
                '<label>Form<select name="source">' + options(['Contact page', 'Quote form', 'WhatsApp popup', 'Careers'], filters.source, 'All forms') + '</select></label>' +
                '<label>From<input type="date" name="from" value="' + esc(filters.from) + '"></label>' +
                '<label>To<input type="date" name="to" value="' + esc(filters.to) + '"></label>' +
                '<div style="display:flex;gap:6px"><button class="btn btn-dark" type="submit">Filter</button>' +
                '<button class="btn btn-ghost" type="button" id="clear">Clear</button></div>' +
            '</form>' +
            '<div class="card" style="padding:0">' + (result.data.length ?
                '<div class="table-wrap"><table><thead><tr><th>Received</th><th>Name</th><th class="hide-sm">Phone</th><th class="hide-sm">Form</th><th>Status</th><th class="hide-sm">Follow-up</th></tr></thead><tbody>' +
                result.data.map(function (lead) {
                    var overdue = lead.follow_up_on && lead.follow_up_on < today && OPEN_STATUSES.indexOf(lead.status) !== -1;
                    return '<tr data-href="#/leads/' + esc(lead.id) + '">' +
                        '<td class="num">' + esc(formatDate(lead.created_at, true)) + '</td>' +
                        '<td><b>' + esc(lead.name) + '</b>' + '<div class="small show-sm">' + esc(lead.phone) + '</div>' + (lead.city ? '<div class="small">' + esc(lead.city) + '</div>' : '') + '</td>' +
                        '<td class="num hide-sm">' + esc(lead.phone) + '</td>' +
                        '<td class="hide-sm">' + esc(lead.source) + '</td>' +
                        '<td>' + badge(lead.status) + '</td>' +
                        '<td class="hide-sm num ' + (overdue ? 'overdue' : '') + '">' + esc(formatDate(lead.follow_up_on)) + '</td></tr>';
                }).join('') + '</tbody></table></div>'
                : '<div class="empty">No leads match these filters.</div>') + '</div>' +
            '<div class="pager"><span class="muted">Page ' + filters.page + ' of ' + pages + '</span><div style="display:flex;gap:6px">' +
                '<button class="btn btn-ghost" id="prev"' + (filters.page <= 1 ? ' disabled' : '') + '>← Newer</button>' +
                '<button class="btn btn-ghost" id="next"' + (filters.page >= pages ? ' disabled' : '') + '>Older →</button></div></div>';

        $('#filters').addEventListener('submit', function (event) {
            event.preventDefault();
            var form = event.target;
            writeFilters({ q: form.q.value.trim(), status: form.status.value, source: form.source.value, from: form.from.value, to: form.to.value, page: 1 });
        });
        $('#clear').addEventListener('click', function () { location.hash = '#/leads'; });
        $('#prev').addEventListener('click', function () { filters.page--; writeFilters(filters); });
        $('#next').addEventListener('click', function () { filters.page++; writeFilters(filters); });
        $('#export').addEventListener('click', function (event) { exportCsv(filters, event.target).catch(fail); });
    };

    var exportCsv = async function (filters, button) {
        busy(button, true);
        var result = await leadsQuery(filters, 'created_at,name,phone,email,city,service,message,source,page,status,follow_up_on,assigned_to,value_inr').limit(10000);
        busy(button, false);
        if (result.error) throw result.error;
        var columns = ['created_at', 'name', 'phone', 'email', 'city', 'service', 'message', 'source', 'page', 'status', 'follow_up_on', 'assigned_to', 'value_inr'];
        var cell = function (value) {
            var text = value == null ? '' : String(value);
            if (/^[=+\-@]/.test(text)) text = "'" + text; // stop spreadsheet formula injection
            return '"' + text.replace(/"/g, '""') + '"';
        };
        var lines = [columns.join(',')].concat(result.data.map(function (lead) {
            return columns.map(function (c) { return cell(c === 'created_at' ? formatDate(lead[c], true) : lead[c]); }).join(',');
        }));
        var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'akhilesh-leads-' + todayIso() + '.csv';
        link.click();
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
        toast('Exported ' + result.data.length + ' leads.');
    };

    // ── Lead detail ────────────────────────────────────────────────────────
    var renderLead = async function (id) {
        var leadResult = await sb.from('leads').select('*').eq('id', id).maybeSingle();
        if (leadResult.error) throw leadResult.error;
        var lead = leadResult.data;
        if (!lead) { view.innerHTML = '<a class="back" href="#/leads">← All leads</a><div class="card empty">Lead not found.</div>'; return; }
        var notesResult = await sb.from('lead_notes').select('*').eq('lead_id', id).order('created_at', { ascending: false });
        if (notesResult.error) throw notesResult.error;

        var detail = function (label, value) { return value ? '<dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd>' : ''; };
        var page = lead.page ? '<dt>Page</dt><dd><a href="' + esc(lead.page) + '" target="_blank" rel="noopener">' + esc(lead.page.replace(/^https?:\/\/(www\.)?/, '')) + '</a></dd>' : '';
        var replySubject = encodeURIComponent('Re: Your enquiry with Akhilesh Industries');

        view.innerHTML =
            '<a class="back" href="#/leads">← All leads</a>' +
            '<div class="page-head"><h1>' + esc(lead.name) + ' ' + badge(lead.status) + '</h1>' +
                '<span class="muted">Received ' + esc(formatDate(lead.created_at, true)) + '</span></div>' +
            '<section class="grid grid-main">' +
                '<div class="grid">' +
                    '<div class="card"><h2>Enquiry</h2><dl class="details">' +
                        detail('Phone', lead.phone) + detail('Email', lead.email) + detail('City', lead.city) +
                        detail('Service', lead.service) + detail('Message', lead.message) + detail('Form', lead.source) + page +
                        (lead.drawing_path ? '<dt>Drawing</dt><dd><button class="btn btn-ghost" id="drawing">Download ' + esc(lead.drawing_path.split('/').pop()) + '</button></dd>' : '') +
                    '</dl>' +
                    '<div class="actions">' +
                        '<a class="btn btn-dark" href="tel:' + esc(lead.phone.replace(/[^\d+]/g, '')) + '">Call</a>' +
                        '<a class="btn btn-ghost" target="_blank" rel="noopener" href="https://wa.me/' + esc(whatsappNumber(lead.phone)) + '?text=' + encodeURIComponent('Hello ' + lead.name + ', this is Akhilesh Industries regarding your enquiry.') + '">WhatsApp</a>' +
                        (lead.email ? '<a class="btn btn-ghost" href="mailto:' + esc(lead.email) + '?subject=' + replySubject + '">Email</a>' : '') +
                    '</div></div>' +
                    '<div class="card"><h2>Notes</h2>' +
                        '<form id="note-form" class="stack" style="margin-bottom:14px"><textarea name="body" placeholder="Call summary, quote sent, next step…" required></textarea>' +
                        '<button class="btn btn-dark" type="submit" style="justify-self:start">Add note</button></form>' +
                        (notesResult.data.length ? '<ul class="notes">' + notesResult.data.map(function (note) {
                            return '<li><div class="meta">' + esc(formatDate(note.created_at, true)) + ' · ' + esc(note.author_email || '') + '</div>' + esc(note.body) + '</li>';
                        }).join('') + '</ul>' : '<p class="muted">No notes yet.</p>') +
                    '</div>' +
                '</div>' +
                '<form id="lead-form" class="card stack"><h2>Status &amp; follow-up</h2>' +
                    '<label>Status<select name="status">' + STATUSES.map(function (s) {
                        return '<option value="' + s + '"' + (s === lead.status ? ' selected' : '') + '>' + cap(s) + '</option>';
                    }).join('') + '</select></label>' +
                    '<label>Follow-up date<input type="date" name="follow_up_on" value="' + esc(lead.follow_up_on || '') + '"></label>' +
                    '<label>Assigned to<input type="text" name="assigned_to" maxlength="80" placeholder="e.g. Akhilesh" value="' + esc(lead.assigned_to || '') + '"></label>' +
                    '<label>Deal value (₹)<input type="number" name="value_inr" min="0" step="1" value="' + esc(lead.value_inr == null ? '' : lead.value_inr) + '"></label>' +
                    '<button class="btn btn-primary" type="submit">Save changes</button>' +
                    '<p class="muted" style="margin:0;font-size:12px">Last updated ' + esc(formatDate(lead.updated_at, true)) + '</p>' +
                    '<button class="btn btn-danger" type="button" id="delete">Delete lead</button>' +
                '</form>' +
            '</section>';

        $('#lead-form').addEventListener('submit', async function (event) {
            event.preventDefault();
            var form = event.target, button = form.querySelector('button[type=submit]');
            busy(button, true);
            var result = await sb.from('leads').update({
                status: form.status.value,
                follow_up_on: form.follow_up_on.value || null,
                assigned_to: form.assigned_to.value.trim() || null,
                value_inr: form.value_inr.value === '' ? null : Number(form.value_inr.value),
            }).eq('id', id);
            busy(button, false);
            if (result.error) return fail(result.error);
            toast('Saved.');
            renderLead(id).catch(fail);
        });

        $('#note-form').addEventListener('submit', async function (event) {
            event.preventDefault();
            var form = event.target, button = form.querySelector('button[type=submit]');
            busy(button, true);
            var result = await sb.from('lead_notes').insert({ lead_id: id, body: form.body.value.trim(), author_email: currentUser.email });
            busy(button, false);
            if (result.error) return fail(result.error);
            renderLead(id).catch(fail);
        });

        $('#delete').addEventListener('click', async function () {
            if (!confirm('Delete this lead and its notes permanently? This cannot be undone.\n\nTip: set the status to "Spam" or "Lost" instead to keep it in the records.')) return;
            if (lead.drawing_path) await sb.storage.from('drawings').remove([lead.drawing_path]);
            var result = await sb.from('leads').delete().eq('id', id);
            if (result.error) return fail(result.error);
            toast('Lead deleted.');
            location.hash = '#/leads';
        });

        var drawingButton = $('#drawing');
        if (drawingButton) drawingButton.addEventListener('click', async function () {
            busy(drawingButton, true);
            var result = await sb.storage.from('drawings').createSignedUrl(lead.drawing_path, 300, { download: true });
            busy(drawingButton, false);
            if (result.error) return fail(result.error);
            location.href = result.data.signedUrl;
        });
    };

    // Rows link to a lead (whole row is the hit target).
    document.addEventListener('click', function (event) {
        var row = event.target.closest('tr[data-href]');
        if (row && !event.target.closest('a,button')) location.hash = row.getAttribute('data-href');
    });

    // ── Start ──────────────────────────────────────────────────────────────
    var start = async function () {
        if (!config.supabaseUrl || !config.supabaseKey || !window.supabase) {
            showAuth();
            $('#login-form').hidden = true;
            authMessage('Admin panel is not connected yet: add the Supabase publishable key in admin/config.js.', 'error');
            return;
        }
        sb = window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
        });
        bindAuthForms();

        var recovering = /type=recovery/.test(location.hash);
        sb.auth.onAuthStateChange(function (event) {
            if (event === 'PASSWORD_RECOVERY') { recovering = true; showAuth('newpass-form'); }
        });

        var session = (await sb.auth.getSession()).data.session;
        if (recovering) return showAuth('newpass-form');
        if (session) return enterApp(session.user);
        showAuth();
    };

    // Shared helpers for content.js (gallery and blog screens).
    window.AdminApp = {
        addRoute: function (name, render) { extraRoutes[name] = render; },
        client: function () { return sb; },
        user: function () { return currentUser; },
        view: view, esc: esc, toast: toast, fail: fail, busy: busy, formatDate: formatDate,
    };

    window.addEventListener('hashchange', route);
    // Start after all admin scripts (content.js adds the gallery and blog screens) have loaded.
    document.addEventListener('DOMContentLoaded', function () {
        start().catch(function (error) { fail(error); showAuth(); });
    });
})();
