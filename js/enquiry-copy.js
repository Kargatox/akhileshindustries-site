/*
 * Sends a copy of every website enquiry to the tracking inbox (via FormSubmit.co),
 * so enquiries can be counted. The real form submission is never blocked or changed.
 * First use: FormSubmit emails an "Activate form" link to the inbox; click it once.
 */
(function () {
    var COPY_ENDPOINT = 'https://formsubmit.co/ajax/kargatox@gmail.com';
    var CUSTOMER_FIELDS = ['name', 'mobile_no', 'mobile_number', 'email_id', 'city', 'service', 'message'];

    var fieldValue = function (form, name) {
        var field = form.querySelector('[name="' + name + '"]');
        if (!field) return '';
        if (field.type === 'checkbox') return field.checked ? field.value : '';
        return (field.value || '').trim();
    };

    var isBot = function (form) {
        return fieldValue(form, 'honeypot_field') !== '' || fieldValue(form, 'contact_me_by_fax_only') !== '';
    };

    var buildCopy = function (form, source) {
        var copy = new FormData();
        copy.append('_subject', 'Website Enquiry – ' + source + ' – Akhilesh Industries');
        copy.append('_template', 'table');
        copy.append('_captcha', 'false');
        copy.append('source', source);

        CUSTOMER_FIELDS.forEach(function (name) {
            var value = fieldValue(form, name);
            if (value !== '') copy.append(name, value);
        });

        var fileInput = form.querySelector('input[type="file"]');
        if (fileInput && fileInput.files && fileInput.files.length) {
            copy.append('drawing_file', fileInput.files[0].name + ' (attached in the main enquiry email)');
        }

        copy.append('page', window.location.href);
        copy.append('submitted_at', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }));
        return copy;
    };

    window.sendEnquiryCopy = function (form, source) {
        try {
            if (!form || isBot(form)) return;
            fetch(COPY_ENDPOINT, {
                method: 'POST',
                body: buildCopy(form, source),
                headers: { 'Accept': 'application/json' },
                keepalive: true
            }).catch(function () { /* the copy is best effort only */ });
        } catch (error) { /* never break the real submission */ }
    };

    var quoteSource = function () {
        var heading = document.querySelector('h1');
        var title = heading ? heading.textContent.trim().replace(/\s+/g, ' ') : document.title;
        return 'Quote form – ' + title.split(' | ')[0];
    };

    // Runs after the form's own handlers (bubble phase), so a failed captcha or a
    // double click (handlers call preventDefault) does not send a copy.
    document.addEventListener('submit', function (event) {
        if (event.defaultPrevented) return;
        var form = event.target;
        if (form.id === 'form1') window.sendEnquiryCopy(form, 'Contact page');
        else if (form.classList.contains('quote-form')) window.sendEnquiryCopy(form, quoteSource());
    });
})();
