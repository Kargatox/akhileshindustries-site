/* Adds the photos and videos uploaded in the admin panel (/admin/#/gallery) to the gallery page,
 * before the original photos. Uses the public (publishable) key: it can only read published items. */
(function () {
    var SUPABASE_URL = 'https://viwuyznewtpvrzddowsq.supabase.co';
    var PUBLISHABLE_KEY = 'sb_publishable_yUmrpP5H-csQGFDm1wWIbQ_Ag9urHU_';
    var grid = document.querySelector('.mixitup-gallery .filter-list');
    if (!grid || !window.fetch) return;

    var esc = function (text) {
        return String(text == null ? '' : text).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    };
    var fileUrl = function (path) {
        return SUPABASE_URL + '/storage/v1/object/public/gallery/' + path.split('/').map(encodeURIComponent).join('/');
    };

    fetch(SUPABASE_URL + '/rest/v1/gallery_items?select=kind,path,caption&published=eq.true&order=sort.asc,created_at.desc&limit=200', {
        headers: { apikey: PUBLISHABLE_KEY },
    })
        .then(function (response) { return response.ok ? response.json() : []; })
        .then(function (items) {
            if (!items.length) return;
            var html = items.map(function (item) {
                var url = esc(fileUrl(item.path)), caption = esc(item.caption || 'Akhilesh Industries work');
                var media = item.kind === 'video'
                    ? '<video src="' + url + '#t=0.5" controls muted playsinline preload="metadata" aria-label="' + caption + '" style="width:100%;display:block"></video>'
                    : '<a href="' + url + '"><img alt="' + caption + '" src="' + url + '" loading="lazy" decoding="async"></a>';
                return '<div class="product-block all mix col-lg-3 col-md-6 col-sm-12"><div class="inner-box"><div class="image">' + media + '</div></div></div>';
            }).join('');
            grid.insertAdjacentHTML('afterbegin', html);
        })
        .catch(function () { /* the original photos still show */ });
})();
