/* Admin screens for website content: Gallery (#/gallery) and Blog (#/blog, #/blog/new, #/blog/<id>).
 * Files go to Supabase Storage (public buckets "gallery" and "blog"); rows to gallery_items / posts. */
(function () {
    'use strict';

    var app = window.AdminApp;
    if (!app) return;
    var esc = app.esc, toast = app.toast, fail = app.fail, busy = app.busy, view = app.view;
    var $ = function (selector, root) { return (root || document).querySelector(selector); };
    var QUILL = 'https://cdn.jsdelivr.net/npm/quill@2.0.3/dist/';
    var MAX_VIDEO_BYTES = 50 * 1024 * 1024;

    var publicUrl = function (bucket, path) { return app.client().storage.from(bucket).getPublicUrl(path).data.publicUrl; };
    var slugify = function (text) {
        return String(text || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
            .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
    };
    var fileName = function (name, extension) {
        var base = slugify(String(name).replace(/\.[^.]+$/, '')) || 'file';
        return new Date().toISOString().slice(0, 10) + '-' + Math.random().toString(36).slice(2, 7) + '-' + base + '.' + extension;
    };

    // Shrinks photos before upload (max width, JPEG) so the website stays fast.
    var compressImage = async function (file, maxWidth) {
        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { blob: file, extension: file.name.split('.').pop().toLowerCase() };
        var bitmap = await createImageBitmap(file);
        var scale = Math.min(1, maxWidth / bitmap.width);
        if (scale === 1 && file.size < 400 * 1024 && file.type === 'image/jpeg') return { blob: file, extension: 'jpg' };
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        var context = canvas.getContext('2d');
        context.fillStyle = '#ffffff'; // transparent PNGs get a white background
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.82); });
        return { blob: blob, extension: 'jpg' };
    };

    var upload = async function (bucket, file, maxWidth) {
        var isVideo = /^video\//.test(file.type);
        if (isVideo && file.size > MAX_VIDEO_BYTES) throw new Error(file.name + ' is larger than 50 MB. Please shorten or compress the video.');
        var prepared = isVideo ? { blob: file, extension: 'mp4' } : await compressImage(file, maxWidth);
        var path = fileName(file.name, prepared.extension);
        var result = await app.client().storage.from(bucket).upload(path, prepared.blob, {
            contentType: isVideo ? 'video/mp4' : 'image/jpeg', cacheControl: '31536000', upsert: false,
        });
        if (result.error) throw result.error;
        return { path: path, kind: isVideo ? 'video' : 'image' };
    };

    // ── Gallery ────────────────────────────────────────────────────────────
    var renderGallery = async function () {
        var sb = app.client();
        var result = await sb.from('gallery_items').select('*').order('sort').order('created_at', { ascending: false });
        if (result.error) throw result.error;
        var items = result.data;
        var categories = Array.from(new Set(items.map(function (i) { return i.category; }).filter(Boolean))).sort();

        view.innerHTML =
            '<div class="page-head"><h1>Gallery <span class="muted" style="font-size:16px;font-weight:500">' + items.length + '</span></h1>' +
                '<a class="btn btn-ghost" href="../gallery.php" target="_blank" rel="noopener">View gallery page</a></div>' +
            '<form id="upload-form" class="card filters" style="grid-template-columns:2fr 1fr auto">' +
                '<label>Photos or videos<input type="file" name="files" accept="image/jpeg,image/png,image/webp,video/mp4" multiple required></label>' +
                '<label>Category (optional)<input type="text" name="category" list="categories" maxlength="60" placeholder="e.g. Laser cutting"></label>' +
                '<button class="btn btn-primary" type="submit">Upload</button>' +
                '<datalist id="categories">' + categories.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
                '<p class="muted" id="upload-status" style="grid-column:1/-1;margin:0;font-size:12px">Photos are resized to 1920 px wide. Videos: MP4, up to 50 MB. New items appear first on the gallery page, after the existing photos.</p>' +
            '</form>' +
            (items.length ? '<div class="media-grid">' + items.map(galleryCard).join('') + '</div>'
                : '<div class="card empty">No photos uploaded yet. The gallery page still shows its original photos.</div>');

        $('#upload-form').addEventListener('submit', async function (event) {
            event.preventDefault();
            var form = event.target, button = form.querySelector('button[type=submit]'), status = $('#upload-status');
            var files = Array.prototype.slice.call(form.files.files);
            var firstSort = items.length ? Math.min.apply(null, items.map(function (i) { return i.sort; })) - files.length : 0;
            busy(button, true);
            try {
                for (var index = 0; index < files.length; index++) {
                    status.textContent = 'Uploading ' + (index + 1) + ' of ' + files.length + ': ' + files[index].name + '…';
                    var stored = await upload('gallery', files[index], 1920);
                    var insert = await sb.from('gallery_items').insert({
                        kind: stored.kind, path: stored.path, category: form.category.value.trim() || null,
                        caption: files[index].name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), sort: firstSort + index, published: true,
                    });
                    if (insert.error) throw insert.error;
                }
                toast('Uploaded ' + files.length + ' file' + (files.length > 1 ? 's' : '') + '.');
                renderGallery().catch(fail);
            } catch (error) {
                busy(button, false);
                status.textContent = '';
                fail(error);
            }
        });

        view.querySelectorAll('.media-card').forEach(function (card) { bindGalleryCard(card, items); });
    };

    var galleryCard = function (item) {
        var url = publicUrl('gallery', item.path);
        var media = item.kind === 'video'
            ? '<video src="' + esc(url) + '#t=0.5" muted playsinline preload="metadata" controls></video>'
            : '<img src="' + esc(url) + '" alt="' + esc(item.caption || '') + '" loading="lazy">';
        return '<div class="media-card card' + (item.published ? '' : ' unpublished') + '" data-id="' + esc(item.id) + '">' +
            '<div class="media">' + media + (item.published ? '' : '<span class="badge lost hidden-badge">Hidden</span>') + '</div>' +
            '<label>Caption (also the image description)<input type="text" name="caption" maxlength="150" value="' + esc(item.caption || '') + '"></label>' +
            '<label>Category<input type="text" name="category" list="categories" maxlength="60" value="' + esc(item.category || '') + '"></label>' +
            '<label class="check"><input type="checkbox" name="published"' + (item.published ? ' checked' : '') + '> Show on website</label>' +
            '<div class="card-actions">' +
                '<button class="btn btn-ghost" data-move="-1" title="Move earlier" aria-label="Move earlier">←</button>' +
                '<button class="btn btn-ghost" data-move="1" title="Move later" aria-label="Move later">→</button>' +
                '<button class="btn btn-danger" data-delete>Delete</button>' +
            '</div></div>';
    };

    var bindGalleryCard = function (card, items) {
        var sb = app.client();
        var id = card.getAttribute('data-id');
        var item = items.filter(function (i) { return i.id === id; })[0];

        card.querySelectorAll('input').forEach(function (input) {
            input.addEventListener('change', async function () {
                var changes = {};
                changes[input.name] = input.type === 'checkbox' ? input.checked : (input.value.trim() || null);
                var result = await sb.from('gallery_items').update(changes).eq('id', id);
                if (result.error) return fail(result.error);
                item[input.name] = changes[input.name];
                if (input.type === 'checkbox') return renderGallery().catch(fail);
                toast('Saved.');
            });
        });

        card.querySelectorAll('[data-move]').forEach(function (button) {
            button.addEventListener('click', async function () {
                var index = items.indexOf(item), other = items[index + Number(button.getAttribute('data-move'))];
                if (!other) return;
                // Renumber everything so equal sort values can't block a swap.
                var order = items.slice();
                order[index] = other; order[items.indexOf(other)] = item;
                busy(button, true);
                for (var i = 0; i < order.length; i++) {
                    if (order[i].sort === i) continue;
                    var result = await sb.from('gallery_items').update({ sort: i }).eq('id', order[i].id);
                    if (result.error) { busy(button, false); return fail(result.error); }
                }
                renderGallery().catch(fail);
            });
        });

        card.querySelector('[data-delete]').addEventListener('click', async function () {
            if (!confirm('Delete this ' + item.kind + ' from the gallery permanently?')) return;
            await sb.storage.from('gallery').remove([item.path]);
            var result = await sb.from('gallery_items').delete().eq('id', id);
            if (result.error) return fail(result.error);
            toast('Deleted.');
            renderGallery().catch(fail);
        });
    };

    // ── Blog list ──────────────────────────────────────────────────────────
    var renderBlog = async function (parts) {
        if (parts[0]) return renderEditor(parts[0]);
        var result = await app.client().from('posts').select('id,title,slug,status,published_at,updated_at').order('updated_at', { ascending: false });
        if (result.error) throw result.error;
        var posts = result.data;
        view.innerHTML =
            '<div class="page-head"><h1>Blog <span class="muted" style="font-size:16px;font-weight:500">' + posts.length + '</span></h1>' +
                '<div style="display:flex;gap:8px"><a class="btn btn-ghost" href="../blog" target="_blank" rel="noopener">View blog</a>' +
                '<a class="btn btn-primary" href="#/blog/new">New post</a></div></div>' +
            '<div class="card" style="padding:0">' + (posts.length ?
                '<div class="table-wrap"><table><thead><tr><th>Title</th><th>Status</th><th class="hide-sm">Published</th><th class="hide-sm">Last edited</th></tr></thead><tbody>' +
                posts.map(function (post) {
                    return '<tr data-href="#/blog/' + esc(post.id) + '"><td><b>' + esc(post.title) + '</b><div class="small">/blog/' + esc(post.slug) + '</div></td>' +
                        '<td><span class="badge ' + (post.status === 'published' ? 'won' : 'lost') + '">' + (post.status === 'published' ? 'Published' : 'Draft') + '</span></td>' +
                        '<td class="hide-sm num">' + esc(app.formatDate(post.published_at)) + '</td>' +
                        '<td class="hide-sm num">' + esc(app.formatDate(post.updated_at, true)) + '</td></tr>';
                }).join('') + '</tbody></table></div>'
                : '<div class="empty">No posts yet. Click <b>New post</b> to write the first one.</div>') + '</div>';
    };

    // ── Blog editor ────────────────────────────────────────────────────────
    var loadQuill = function () {
        if (window.Quill) return Promise.resolve();
        if (loadQuill.promise) return loadQuill.promise;
        var css = document.createElement('link');
        css.rel = 'stylesheet'; css.href = QUILL + 'quill.snow.css';
        document.head.appendChild(css);
        loadQuill.promise = new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = QUILL + 'quill.js';
            script.onload = resolve;
            script.onerror = function () { loadQuill.promise = null; reject(new Error('Could not load the text editor. Check the internet connection.')); };
            document.head.appendChild(script);
        });
        return loadQuill.promise;
    };

    var renderEditor = async function (id) {
        var sb = app.client();
        var isNew = id === 'new';
        var post = { title: '', slug: '', excerpt: '', body_html: '', cover_path: null, seo_title: '', seo_description: '', status: 'draft', published_at: null };
        if (!isNew) {
            var result = await sb.from('posts').select('*').eq('id', id).maybeSingle();
            if (result.error) throw result.error;
            if (!result.data) { view.innerHTML = '<a class="back" href="#/blog">← All posts</a><div class="card empty">Post not found.</div>'; return; }
            post = result.data;
        }
        await loadQuill();
        var published = post.status === 'published';

        view.innerHTML =
            '<a class="back" href="#/blog">← All posts</a>' +
            '<div class="page-head"><h1>' + (isNew ? 'New post' : 'Edit post') + ' <span class="badge ' + (published ? 'won' : 'lost') + '">' + (published ? 'Published' : 'Draft') + '</span></h1>' +
                (published ? '<a class="btn btn-ghost" target="_blank" rel="noopener" href="../blog/' + esc(post.slug) + '">View on website</a>' : '') + '</div>' +
            '<form id="post-form" class="grid grid-main">' +
                '<div class="grid">' +
                    '<div class="card stack">' +
                        '<label>Title<input type="text" name="title" maxlength="140" required value="' + esc(post.title) + '" placeholder="e.g. How to prepare a DXF drawing for laser cutting"></label>' +
                        '<label>Short summary (shown on the blog list)<textarea name="excerpt" maxlength="300" style="min-height:60px">' + esc(post.excerpt || '') + '</textarea></label>' +
                        '<div><div style="font-weight:500;font-size:13px;margin-bottom:4px">Article</div><div id="editor"></div></div>' +
                    '</div>' +
                '</div>' +
                '<div class="grid">' +
                    '<div class="card stack"><h2>Publish</h2>' +
                        '<button class="btn btn-primary" type="submit" data-status="published">' + (published ? 'Update published post' : 'Publish') + '</button>' +
                        '<button class="btn btn-ghost" type="submit" data-status="draft">' + (published ? 'Unpublish (back to draft)' : 'Save draft') + '</button>' +
                        '<p class="muted" style="margin:0;font-size:12px">' + (post.published_at ? 'Published ' + esc(app.formatDate(post.published_at, true)) + '. ' : '') +
                            'Changes appear on the website within 5 minutes.</p>' +
                        (isNew ? '' : '<button class="btn btn-danger" type="button" id="delete-post">Delete post</button>') +
                    '</div>' +
                    '<div class="card stack"><h2>Cover image</h2>' +
                        '<div id="cover-preview">' + coverPreview(post.cover_path) + '</div>' +
                        '<input type="file" name="cover" accept="image/jpeg,image/png,image/webp">' +
                        (post.cover_path ? '<button class="link" type="button" id="remove-cover" style="justify-self:start">Remove cover</button>' : '') +
                    '</div>' +
                    '<div class="card stack"><h2>Search engines (SEO)</h2>' +
                        '<label>Web address<div style="display:flex;align-items:center;gap:4px"><span class="muted">/blog/</span><input type="text" name="slug" maxlength="80" pattern="[a-z0-9]+(-[a-z0-9]+)*" value="' + esc(post.slug) + '" placeholder="made from the title"></div></label>' +
                        '<label>SEO title (optional)<input type="text" name="seo_title" maxlength="70" value="' + esc(post.seo_title || '') + '" placeholder="Defaults to the title"></label>' +
                        '<label>Meta description (optional)<textarea name="seo_description" maxlength="160" style="min-height:60px" placeholder="Defaults to the summary">' + esc(post.seo_description || '') + '</textarea></label>' +
                    '</div>' +
                '</div>' +
            '</form>';

        var form = $('#post-form');
        var quill = new window.Quill('#editor', {
            theme: 'snow',
            placeholder: 'Write the article…',
            modules: { toolbar: { container: [[{ header: [2, 3, false] }], ['bold', 'italic', 'underline'], [{ list: 'ordered' }, { list: 'bullet' }], ['blockquote', 'link', 'image'], ['clean']],
                handlers: { image: function () { insertImage(quill); } } } },
        });
        if (post.body_html) quill.clipboard.dangerouslyPasteHTML(post.body_html);

        // The web address follows the title until it is edited by hand (and is fixed once published).
        var slugTouched = Boolean(post.slug);
        form.slug.addEventListener('input', function () { slugTouched = true; });
        form.title.addEventListener('input', function () { if (!slugTouched) form.slug.value = slugify(form.title.value); });

        var coverPath = post.cover_path;
        form.cover.addEventListener('change', async function () {
            var file = form.cover.files[0];
            if (!file) return;
            try {
                $('#cover-preview').innerHTML = '<p class="muted">Uploading…</p>';
                coverPath = (await upload('blog', file, 1600)).path;
                $('#cover-preview').innerHTML = coverPreview(coverPath);
            } catch (error) { $('#cover-preview').innerHTML = coverPreview(coverPath); fail(error); }
        });
        var removeCover = $('#remove-cover');
        if (removeCover) removeCover.addEventListener('click', function () { coverPath = null; $('#cover-preview').innerHTML = coverPreview(null); removeCover.remove(); });

        form.addEventListener('submit', async function (event) {
            event.preventDefault();
            var status = event.submitter ? event.submitter.getAttribute('data-status') : 'draft';
            var body = quill.getSemanticHTML().replace(/&nbsp;/g, ' ');
            var slug = form.slug.value.trim() || slugify(form.title.value);
            if (status === 'published' && quill.getText().trim().length < 50) return toast('Please write the article (at least a few sentences) before publishing.', true);
            if (!slug) return toast('Please enter a title.', true);
            var row = {
                title: form.title.value.trim(), slug: slug, excerpt: form.excerpt.value.trim() || null, body_html: body,
                cover_path: coverPath, seo_title: form.seo_title.value.trim() || null, seo_description: form.seo_description.value.trim() || null,
                status: status, published_at: status === 'published' ? (post.published_at || new Date().toISOString()) : post.published_at,
            };
            var buttons = form.querySelectorAll('button[type=submit]');
            buttons.forEach(function (b) { busy(b, true); });
            var result = isNew ? await sb.from('posts').insert(row).select('id').single() : await sb.from('posts').update(row).eq('id', id).select('id').single();
            buttons.forEach(function (b) { busy(b, false); });
            if (result.error) {
                if (result.error.code === '23505') return toast('Another post already uses the web address /blog/' + slug + '. Please change it.', true);
                return fail(result.error);
            }
            toast(status === 'published' ? 'Published. It will be on the website within 5 minutes.' : 'Saved as draft.');
            if (isNew) location.hash = '#/blog/' + result.data.id; else renderEditor(id).catch(fail);
        });

        var deleteButton = $('#delete-post');
        if (deleteButton) deleteButton.addEventListener('click', async function () {
            if (!confirm('Delete "' + post.title + '" permanently? This cannot be undone.')) return;
            var result = await sb.from('posts').delete().eq('id', id);
            if (result.error) return fail(result.error);
            if (post.cover_path) await sb.storage.from('blog').remove([post.cover_path]);
            toast('Post deleted.');
            location.hash = '#/blog';
        });
    };

    var coverPreview = function (path) {
        return path ? '<img src="' + esc(publicUrl('blog', path)) + '" alt="Cover" style="width:100%;border-radius:8px">' : '<p class="muted" style="margin:0">No cover image. One makes the post look better on the blog list and when shared.</p>';
    };

    var insertImage = function (quill) {
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/webp';
        input.onchange = async function () {
            if (!input.files[0]) return;
            var range = quill.getSelection(true);
            try {
                toast('Uploading image…');
                var stored = await upload('blog', input.files[0], 1600);
                quill.insertEmbed(range.index, 'image', publicUrl('blog', stored.path), 'user');
                quill.setSelection(range.index + 1);
            } catch (error) { fail(error); }
        };
        input.click();
    };

    app.addRoute('gallery', function () { return renderGallery(); });
    app.addRoute('blog', renderBlog);
})();
