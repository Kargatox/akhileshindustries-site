// Netlify Function: the public blog, rendered on the server so posts are normal, indexable pages.
//   /blog                 list of published posts
//   /blog/<slug>          one post
//   /sitemap-blog.xml     sitemap of all published posts (listed in robots.txt)
// Posts are written in the admin panel (/admin/#/blog) and stored in Supabase (table "posts").
// Pages are cached on Netlify's CDN for 5 minutes, so a newly published post shows up within minutes.
const db = require('../lib/supabase');
const shell = require('../lib/blog-shell');

const SITE = (process.env.SITE_URL || 'https://www.akhileshindustries.com').replace(/\/+$/, '');
const SITE_NAME = 'Akhilesh Industries';

const esc = (text) => String(text == null ? '' : text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const publicFile = (bucket, filePath) => `${(process.env.SUPABASE_URL || '').replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${filePath.split('/').map(encodeURIComponent).join('/')}`;
const formatDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

const CACHE_HEADERS = {
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=300, stale-while-revalidate=86400',
};

const page = (statusCode, fields) => {
    const values = {
        ROBOTS: 'index, follow',
        OG_TYPE: 'website',
        OG_IMAGE: `${SITE}/images/logo.png`,
        JSONLD: '',
        ...fields,
    };
    const html = shell.replace(/%%([A-Z_]+)%%/g, (match, key) => (key in values ? values[key] : match));
    return { statusCode, headers: { 'Content-Type': 'text/html; charset=utf-8', ...CACHE_HEADERS }, body: html };
};

const breadcrumb = (items) => items.map(([label, href]) => (href ? `<li><a href="${href}">${esc(label)}</a></li>` : `<li>${esc(label)}</li>`)).join('');

const breadcrumbLd = (items) => jsonLd({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, url], index) => ({ '@type': 'ListItem', position: index + 1, name, item: url })),
});

const renderList = (posts) => {
    const cards = posts.map((post) => {
        const url = `blog/${post.slug}`;
        const cover = post.cover_path
            ? `<a class="cover" href="${url}"><img src="${esc(publicFile('blog', post.cover_path))}" alt="${esc(post.title)}" loading="lazy" decoding="async"></a>`
            : '';
        return `<article class="blog-card">${cover}<div class="body">
            <div class="blog-meta">${esc(formatDate(post.published_at))}</div>
            <h2><a href="${url}">${esc(post.title)}</a></h2>
            ${post.excerpt ? `<p>${esc(post.excerpt)}</p>` : ''}
            <a class="blog-more" href="${url}">Read more</a></div></article>`;
    }).join('\n');
    const content = `<h1 class="text-center heading-one" style="margin-top:40px">News &amp; Insights</h1>
        <p class="text-center">Updates, project stories and practical guides on laser cutting, bending and fabrication from ${SITE_NAME}, Pune.</p>
        ${posts.length ? `<div class="blog-grid">${cards}</div>` : '<div class="blog-empty">New articles are coming soon.</div>'}`;
    const crumbs = [['Home', 'index.php'], ['Blog']];
    return page(200, {
        TITLE: `Blog – Laser Cutting News &amp; Guides | ${SITE_NAME}`,
        DESCRIPTION: 'News, project stories and practical guides on sheet metal and tube laser cutting, bending and fabrication from Akhilesh Industries, MIDC Bhosari, Pune.',
        CANONICAL: `${SITE}/blog`,
        BANNER: 'Blog',
        BREADCRUMB: breadcrumb(crumbs),
        JSONLD: breadcrumbLd([['Home', `${SITE}/`], ['Blog', `${SITE}/blog`]]),
        CONTENT: content,
    });
};

const renderPost = (post) => {
    const url = `${SITE}/blog/${post.slug}`;
    const image = post.cover_path ? publicFile('blog', post.cover_path) : `${SITE}/images/logo.png`;
    const description = post.seo_description || post.excerpt || '';
    const content = `<article class="blog-article">
        <div class="blog-meta">${esc(formatDate(post.published_at))}</div>
        <h1>${esc(post.title)}</h1>
        ${post.cover_path ? `<img class="blog-cover" src="${esc(image)}" alt="${esc(post.title)}">` : ''}
        <div class="blog-content">${post.body_html}</div>
        <a class="blog-back" href="blog">← All articles</a>
    </article>`;
    return page(200, {
        TITLE: esc(post.seo_title || `${post.title} | ${SITE_NAME}`),
        DESCRIPTION: esc(description),
        CANONICAL: url,
        OG_TYPE: 'article',
        OG_IMAGE: esc(image),
        BANNER: 'Blog',
        BREADCRUMB: breadcrumb([['Home', 'index.php'], ['Blog', 'blog'], [post.title]]),
        JSONLD: breadcrumbLd([['Home', `${SITE}/`], ['Blog', `${SITE}/blog`], [post.title, url]]) + '\n    ' + jsonLd({
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: post.title,
            description,
            image,
            datePublished: post.published_at,
            dateModified: post.updated_at || post.published_at,
            mainEntityOfPage: url,
            author: { '@type': 'Organization', name: SITE_NAME },
            publisher: { '@type': 'Organization', name: SITE_NAME, logo: { '@type': 'ImageObject', url: `${SITE}/images/logo.png` } },
        }),
        CONTENT: content,
    });
};

const notFound = () => page(404, {
    TITLE: `Article not found | ${SITE_NAME}`,
    DESCRIPTION: '',
    CANONICAL: `${SITE}/blog`,
    ROBOTS: 'noindex, follow',
    BANNER: 'Blog',
    BREADCRUMB: breadcrumb([['Home', 'index.php'], ['Blog', 'blog'], ['Not found']]),
    CONTENT: '<div class="blog-empty"><h1 class="heading-one">Article not found</h1><p>It may have been moved or unpublished.</p><a class="blog-back" href="blog">← All articles</a></div>',
});

const sitemap = (posts) => ({
    statusCode: 200,
    headers: { 'Content-Type': 'application/xml; charset=utf-8', ...CACHE_HEADERS },
    body: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/blog</loc>${posts[0] ? `<lastmod>${(posts[0].updated_at || posts[0].published_at).slice(0, 10)}</lastmod>` : ''}</url>
${posts.map((post) => `  <url><loc>${SITE}/blog/${post.slug}</loc><lastmod>${(post.updated_at || post.published_at).slice(0, 10)}</lastmod></url>`).join('\n')}
</urlset>
`,
});

// Which page was asked for: "" (list), "sitemap.xml" or a post slug.
const requestedPath = (event) => {
    const raw = event.rawUrl ? new URL(event.rawUrl).pathname : (event.path || '');
    if (/^\/sitemap-blog\.xml$/.test(raw)) return 'sitemap.xml'; // rewrite may keep the original path
    return raw.replace(/^\/\.netlify\/functions\/blog/, '').replace(/^\/blog/, '').replace(/^\/+|\/+$/g, '');
};

exports.handler = async (event) => {
    const slug = requestedPath(event);
    try {
        if (!db.isConfigured()) throw new Error('Supabase is not configured');
        if (slug === 'sitemap.xml' || slug === '') {
            const posts = await db.select('posts', 'select=slug,title,excerpt,cover_path,published_at,updated_at&status=eq.published&order=published_at.desc&limit=500');
            return slug === '' ? renderList(posts) : sitemap(posts);
        }
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return notFound();
        const posts = await db.select('posts', `select=*&status=eq.published&slug=eq.${encodeURIComponent(slug)}&limit=1`);
        return posts.length ? renderPost(posts[0]) : notFound();
    } catch (error) {
        console.error('Blog failed:', error.message);
        return {
            statusCode: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
            body: '<!DOCTYPE html><meta charset="utf-8"><title>Blog temporarily unavailable</title><p style="font-family:Arial;padding:40px">The blog is temporarily unavailable. Please try again in a minute, or visit <a href="/">akhileshindustries.com</a>.</p>',
        };
    }
};
