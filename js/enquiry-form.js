/*
 * Sends website enquiries to our own Netlify Function, which emails them via SMTP.
 * Handles the Contact page form (#form1), the "Get a Quote" form (.quote-form) and the Careers form (.careers-form);
 * the WhatsApp popups call window.submitEnquiry() from footer.php.
 */
(function () {
    var ENDPOINT = '/.netlify/functions/enquiry'; // rewritten to /api/enquiry by vercel.json
    var MAX_FILE_BYTES = 3 * 1024 * 1024;
    var SKIP_FIELDS = ['submit', 'file'];

    var readFile = function (input) {
        return new Promise(function (resolve, reject) {
            var file = input && input.files && input.files[0];
            if (!file) return resolve(null);
            if (file.size > MAX_FILE_BYTES) return reject(new Error('Drawing is too large (max 3 MB). Please email it to akhiind66@gmail.com instead.'));
            var reader = new FileReader();
            reader.onload = function () { resolve({ name: file.name, content: String(reader.result).split(',')[1] }); };
            reader.onerror = function () { reject(new Error('Could not read the drawing file.')); };
            reader.readAsDataURL(file);
        });
    };

    var collectFields = function (form) {
        var data = {};
        Array.prototype.forEach.call(form.elements, function (field) {
            if (!field.name || field.type === 'file' || SKIP_FIELDS.indexOf(field.name) !== -1) return;
            if (field.type === 'checkbox') { if (field.checked) data[field.name] = field.value; return; }
            data[field.name] = field.value;
        });
        return data;
    };

    // Returns the server reply ({status, message}); throws an Error with a readable message on failure.
    window.submitEnquiry = function (form, source) {
        var data = collectFields(form);
        data.source = source;
        data.page = window.location.href;
        return readFile(form.querySelector('input[type="file"]'))
            .then(function (file) {
                if (file) data.file = file;
                return fetch(ENDPOINT, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data)
                });
            })
            .then(function (response) {
                return response.json().catch(function () { return {}; });
            })
            .then(function (reply) {
                if (reply.status !== 'success') throw new Error(reply.message || 'Sorry, the enquiry could not be sent. Please call +91 9763494882.');
                return reply;
            });
    };

    var notify = function (ok, message) {
        if (window.Swal) Swal.fire(ok ? 'Thank you!' : 'Not sent', message, ok ? 'success' : 'error');
        else alert(message);
    };

    var quoteSource = function () {
        var heading = document.querySelector('h1');
        var title = heading ? heading.textContent.trim().replace(/\s+/g, ' ') : document.title;
        return 'Quote form – ' + title.split(' | ')[0];
    };

    var setBusy = function (form, busy) {
        var button = form.querySelector('[type="submit"]');
        if (button) { button.style.opacity = busy ? 0.6 : ''; button.style.pointerEvents = busy ? 'none' : ''; }
        if (!busy && window.jQuery) jQuery(form).data('sending', false); // contact page double-click guard
    };

    // Bubble phase: the form's own checks (captcha, double click) run first and may cancel.
    document.addEventListener('submit', function (event) {
        var form = event.target;
        var isContact = form.id === 'form1';
        var isCareers = form.classList.contains('careers-form');
        if (event.defaultPrevented || (!isContact && !isCareers && !form.classList.contains('quote-form'))) return;
        event.preventDefault();
        setBusy(form, true);
        window.submitEnquiry(form, isContact ? 'Contact page' : isCareers ? 'Careers' : quoteSource())
            .then(function (reply) {
                notify(true, reply.message);
                form.reset();
                if (isContact && typeof window.generateCaptcha === 'function') window.generateCaptcha();
            })
            .catch(function (error) { notify(false, error.message); })
            .then(function () { setBusy(form, false); });
    });
})();
