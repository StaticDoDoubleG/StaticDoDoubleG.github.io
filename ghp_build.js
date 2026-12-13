const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const docsDir = path.join(__dirname, 'docs');

// Post dates come from git history: on GitHub Actions every file's mtime is the checkout
// time, so mtime would stamp every post with the deploy date. --follow keeps the original
// date when a file is moved between folders. Needs the full history (fetch-depth: 0).
function gitDates(fullPath) {
    try {
        const out = execFileSync('git', ['log', '--follow', '--format=%cs', '--', fullPath], {
            cwd: __dirname,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
        if (!out) return null;
        const lines = out.split('\n');
        return { created: lines[lines.length - 1], updated: lines[0] };
    } catch (e) {
        return null;
    }
}

// Markdown -> readable plain text, used for list excerpts and the search index.
// excerpt: also drop headings and tables so the preview starts with the first sentence.
function toPlainText(markdown, { excerpt = false } = {}) {
    let text = markdown.replace(/\r\n/g, '\n')
        .replace(/^---\n[\s\S]*?\n---\n*/, '')              // frontmatter
        .replace(/^#\s+.+\n*/m, '')                           // post title (shown separately)
        .replace(/```[\s\S]*?```/g, '\n')                     // fenced code
        .replace(/\$\$[\s\S]*?\$\$/g, '\n');                  // display math
    if (excerpt) {
        text = text
            .replace(/^\s{0,3}#{1,6}\s.*$/gm, '')                // headings
            .replace(/^\s*\|.*$/gm, '');                       // tables
    }
    return text
        // inline math: keep simple expressions ($t-1$ -> t-1), drop TeX-heavy ones
        .replace(/\$([^$\n]+?)\$/g, (m, tex) => /\\/.test(tex) ? ' ' : tex.replace(/[{}^_]/g, ''))
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')                 // images
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')                // links -> link text
        .replace(/<[^>]*>/g, ' ')                               // html tags
        .replace(/^\s{0,3}#{1,6}\s+/gm, '')                    // heading markers
        .replace(/^\s*>\s?/gm, '')                             // blockquote markers
        .replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm, '')             // horizontal rules
        .replace(/^\s*\|?\s*:?-{3,}.*$/gm, '')                   // table separator rows
        .replace(/\|/g, ' ')                                    // table cell borders
        .replace(/\*\*|__|`|~~/g, '')                           // bold / code / strike markers
        .replace(/(^|\s)\*(\S[^*\n]*?)\*/g, '$1$2')               // *italic*
        .replace(/\s+/g, ' ')
        .trim();
}

const isReadme = (file) => /^readme\.md$/i.test(file);

function cleanTitle(title) {
    return title.trim().replace(/`/g, '').replace(/\*\*?([^*]+)\*\*?/g, '$1');
}

// A folder's README.md is shown as the folder page's intro. Its section headings can name
// subfolders: "## 03. 시퀀스 모델링과 LLM (`03-sequence-and-llm`)" gives the folder
// 03-sequence-and-llm the display name "시퀀스 모델링과 LLM".
function readFolderReadme(dirPath) {
    const file = fs.readdirSync(dirPath).find(isReadme);
    if (!file) return null;
    const fullPath = path.join(dirPath, file);
    const content = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
    const fm = (content.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
    const description = (fm.match(/^description:\s*(.+)$/m) || [])[1];
    const h1 = (content.match(/^#\s+(.+)$/m) || [])[1];
    const childTitles = {};
    for (const m of content.matchAll(/^##\s+(.+?)\s*\(`([^`]+)`\)\s*$/gm)) {
        childTitles[m[2].replace(/\/$/, '')] = cleanTitle(m[1]).replace(/^\d+\.\s*/, '');
    }
    return {
        path: path.relative(docsDir, fullPath).replace(/\\/g, '/'),
        title: h1 ? cleanTitle(h1) : null,
        description: description ? description.trim() : null,
        childTitles
    };
}

function buildTree(dirPath) {
    const items = [];
    const files = fs.readdirSync(dirPath);
    const readme = dirPath === docsDir ? null : readFolderReadme(dirPath);

    for (const file of files) {
        const fullPath = path.join(dirPath, file);
        const stat = fs.statSync(fullPath);
        const relPath = path.relative(docsDir, fullPath).replace(/\\/g, '/');

        if (stat.isDirectory()) {
            const sub = readFolderReadme(fullPath);
            const children = buildTree(fullPath);
            // Skip folders with no documents (e.g. assets/ holding only images)
            if (children.length === 0 && !sub) continue;
            const folder = { type: 'folder', name: file, path: relPath };
            const title = readme && readme.childTitles[file];
            if (title) folder.title = title;
            if (sub) {
                folder.readme = sub.path;
                if (sub.title) folder.readmeTitle = sub.title;
                if (sub.description) folder.description = sub.description;
            }
            folder.children = children;
            items.push(folder);
        } else if (file.toLowerCase().endsWith('.md')) {
            // The README becomes the folder page itself, not a post in the folder
            if (readme && isReadme(file)) continue;
            let thumbnail = null;
            let excerpt = '';
            let mdTitle = null;
            let mdAuthor = null;
            let mdDate = null;
            try {
                const content = fs.readFileSync(fullPath, 'utf8');
                
                // Extract frontmatter
                const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
                if (fmMatch) {
                    const fm = fmMatch[1];
                    const authorMatch = fm.match(/^author:\s*(.+)$/m);
                    if (authorMatch) mdAuthor = authorMatch[1].trim();
                    const dateMatch = fm.match(/^date:\s*(.+)$/m);
                    if (dateMatch) mdDate = dateMatch[1].trim();
                }

                const titleMatch = content.match(/^#\s+(.+)$/m);
                if (titleMatch) {
                    // Plain-text title for lists/sidebar: drop inline-code backticks and bold/italic markers
                    mdTitle = cleanTitle(titleMatch[1]);
                }
                const imgMatch = content.match(/!\[.*?\]\((.*?)\)|<img[^>]+src=["']([^"']+)["']/i);
                if (imgMatch) {
                    thumbnail = imgMatch[1] || imgMatch[2];
                }
                const plainText = toPlainText(content, { excerpt: true });
                excerpt = plainText.substring(0, 120);
                if (plainText.length > 120) excerpt += '...';
            } catch (e) {
                // Ignore errors
            }
            const mtimeDate = stat.mtime.toISOString().split('T')[0];
            const history = gitDates(fullPath);

            items.push({
                type: 'file',
                name: file.replace(/\.md$/i, ''),
                path: relPath,
                title: mdTitle,
                author: mdAuthor,
                thumbnail: thumbnail,
                excerpt: excerpt,
                date: mdDate || (history ? history.created : mtimeDate),
                updated: history ? history.updated : mtimeDate
            });
        }
    }

    // Sort: folders first, then files alphabetically
    items.sort((a, b) => {
        if (a.type !== b.type) {
            return a.type === 'folder' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
    });

    return items;
}

function buildSearchIndex(dirPath) {
    let index = [];
    const files = fs.readdirSync(dirPath);

    for (const file of files) {
        const fullPath = path.join(dirPath, file);
        const stat = fs.statSync(fullPath);
        const relPath = path.relative(docsDir, fullPath).replace(/\\/g, '/');

        if (stat.isDirectory()) {
            index = index.concat(buildSearchIndex(fullPath));
        } else if (file.toLowerCase().endsWith('.md')) {
            const content = fs.readFileSync(fullPath, 'utf8');
            const titleMatch = content.match(/^#\s+(.+)$/m);
            index.push({
                name: file,
                path: relPath,
                title: titleMatch ? cleanTitle(titleMatch[1]) : null,
                // plain text instead of raw markdown: snippets read cleanly and the index is smaller
                text: toPlainText(content)
            });
        }
    }
    return index;
}

// ---------------------------------------------------------------------------
// Pages for search engines and link previews
//
// The blog is one page (index.html) that loads posts with JavaScript. So that every post and
// folder can be shared and indexed on its own, each gets a page of its own at p/...: a copy of
// index.html with the post's title, description and preview tags in <head>, and the post
// rendered as plain HTML for crawlers that do not run JavaScript. In a browser the app then
// starts and shows the post as usual. Also written: sitemap.xml, rss.xml, robots.txt, 404.html.
// ---------------------------------------------------------------------------

const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
const escHtml = (str) => String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const isRaster = (url) => /\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(url || '');

// docs/a/b.md -> p/a/b.html, folder docs/a -> p/a/index.html. Keep in step with pathHref() in app.js.
function pageFile(docPath, isFolder) {
    if (isFolder) return `p/${docPath}/index.html`;
    const stem = docPath.replace(/\.md$/i, '');
    return `p/${/(^|\/)index$/i.test(stem) ? docPath : stem}.html`; // index.md must not take its folder's page
}
// Address relative to the site root, as used in links
function pageHref(docPath, isFolder) {
    if (!docPath) return './';
    return isFolder ? `p/${encPath(docPath)}/` : encPath(pageFile(docPath, false));
}

// Same as resolveDocPath() in app.js: a link target relative to a document under docs/
function resolveDocPath(docPath, relTarget) {
    const resolved = new URL(relTarget, new URL(encPath(docPath || ''), 'https://doc.local/'));
    let decoded = resolved.pathname;
    try { decoded = decodeURIComponent(decoded); } catch (e) { /* keep raw */ }
    return { path: decoded.replace(/^\/+/, ''), hash: resolved.hash || '' };
}

function readSettings() {
    try {
        return JSON.parse(fs.readFileSync(path.join(__dirname, 'settings.json'), 'utf8'));
    } catch (e) {
        return {};
    }
}

// Public address of the site: SITE_URL, settings.json "siteUrl", CNAME, or the GitHub Pages
// address of this repository (GITHUB_REPOSITORY is set on GitHub Actions)
function findSiteUrl(settings) {
    let url = process.env.SITE_URL || settings.siteUrl;
    const cnameFile = path.join(__dirname, 'CNAME');
    if (!url && fs.existsSync(cnameFile)) {
        const host = fs.readFileSync(cnameFile, 'utf8').trim();
        if (host) url = `https://${host}/`;
    }
    if (!url && process.env.GITHUB_REPOSITORY) {
        const [owner, repo] = process.env.GITHUB_REPOSITORY.split('/');
        url = repo.toLowerCase() === `${owner.toLowerCase()}.github.io`
            ? `https://${repo.toLowerCase()}/`
            : `https://${owner.toLowerCase()}.github.io/${repo}/`;
    }
    if (!url) return null;
    return url.endsWith('/') ? url : url + '/';
}

// marked renders the posts for crawlers. It is installed on GitHub Actions (see the workflow);
// without it the pages carry the post as plain text.
async function loadMarked() {
    const dirs = [process.env.BUILD_DEPS, path.join(__dirname, 'node_modules')].filter(Boolean);
    for (const dir of dirs) {
        const entry = path.join(dir, 'marked', 'lib', 'marked.esm.js');
        if (!fs.existsSync(entry)) continue;
        try {
            return (await import(pathToFileURL(entry).href)).Marked;
        } catch (e) {
            console.warn('Could not load marked:', e.message);
        }
    }
    return null;
}

function parseFrontmatter(content) {
    const fm = (content.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
    const field = (name) => {
        const m = fm.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'));
        return m ? m[1].trim().replace(/^(["'])(.*)\1$/, '$2') : null;
    };
    const tagsRaw = field('tags');
    const tags = tagsRaw
        ? tagsRaw.replace(/^\[|\]$/g, '').split(',').map(t => t.trim().replace(/^(["'])(.*)\1$/, '$2')).filter(Boolean)
        : [];
    return { description: field('description'), author: field('author'), tags };
}

function flatten(items, out = { files: [], folders: [] }) {
    for (const item of items) {
        if (item.type === 'folder') {
            out.folders.push(item);
            flatten(item.children, out);
        } else {
            out.files.push(item);
        }
    }
    return out;
}

function toIsoDate(date) {
    if (!date) return null;
    let d = String(date).trim().replace(' ', 'T');
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) d += 'T00:00:00';
    if (!/(Z|[+-]\d{2}:?\d{2})$/.test(d)) d += '+09:00'; // dates in the posts are Korean time
    const t = new Date(d);
    return isNaN(t.getTime()) ? null : t;
}

async function buildPages(tree) {
    const settings = readSettings();
    const siteTitle = settings.siteTitle || 'Blog';
    const siteUrl = findSiteUrl(settings);
    const rootPath = siteUrl ? new URL(siteUrl).pathname : '/';
    const abs = (href) => siteUrl ? new URL(href, siteUrl).href : null;
    if (!siteUrl) console.log('Site address unknown (set SITE_URL or "siteUrl" in settings.json): no sitemap, RSS or canonical links.');

    const template = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    if (!/<script id="site-base">[\s\S]*?<\/script>/.test(template) || !/<title id="page-title">[\s\S]*?<\/title>/.test(template)
        || !/<div id="markdown-container" class="markdown-body">/.test(template)) {
        console.warn('index.html does not have the expected <base> script, <title> or #markdown-container: pages not generated.');
        return;
    }

    const Marked = await loadMarked();
    let currentDoc = '';
    const marked = Marked ? new Marked({
        walkTokens(token) {
            // links and images in the rendered post point where they do on the site
            if (token.type === 'link' && token.href && !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(token.href)) {
                const { path: target, hash } = resolveDocPath(currentDoc, token.href);
                if (/\.md$/i.test(target)) {
                    const folder = /(^|\/)readme\.md$/i.test(target) ? target.split('/').slice(0, -1).join('/') : null;
                    token.href = folder !== null ? pageHref(folder, true) : pageHref(target, false) + hash;
                }
            } else if (token.type === 'image' && token.href && !/^([a-z][a-z0-9+.-]*:|\/|docs\/)/i.test(token.href)) {
                const { path: target } = resolveDocPath(currentDoc, token.href);
                token.href = 'docs/' + encPath(target);
            }
        }
    }) : null;
    if (!marked) console.log('marked not found: pages carry the posts as plain text.');

    const renderBody = (docPath, content) => {
        const body = content.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n*/, '');
        if (!marked) return `<p>${escHtml(toPlainText(content))}</p>`;
        currentDoc = docPath;
        return marked.parse(body);
    };

    const { files, folders } = flatten(tree);
    const folderByPath = new Map(folders.map(f => [f.path, f]));
    const folderLabel = (p) => (folderByPath.get(p) && folderByPath.get(p).title) || p.split('/').pop();
    const crumbs = (docPath, isFolder) => {
        const parts = docPath.split('/');
        const dirs = isFolder ? parts : parts.slice(0, -1);
        const links = [`<a href="./">${escHtml(siteTitle)}</a>`];
        dirs.forEach((_, i) => {
            const p = dirs.slice(0, i + 1).join('/');
            links.push(`<a href="${pageHref(p, true)}">${escHtml(folderLabel(p))}</a>`);
        });
        return `<nav>${links.join(' › ')}</nav>`;
    };

    const makePage = ({ title, description, url, type = 'website', image, published, modified, tags = [], author, body, noindex }) => {
        const fullTitle = title ? `${title} · ${siteTitle}` : siteTitle;
        const head = [
            `<title id="page-title">${escHtml(fullTitle)}</title>`,
            description ? `<meta name="description" content="${escHtml(description)}">` : '',
            noindex ? '<meta name="robots" content="noindex">' : '',
            url ? `<link rel="canonical" href="${escHtml(url)}">` : '',
            `<meta property="og:site_name" content="${escHtml(siteTitle)}">`,
            `<meta property="og:type" content="${type}">`,
            `<meta property="og:title" content="${escHtml(title || siteTitle)}">`,
            description ? `<meta property="og:description" content="${escHtml(description)}">` : '',
            url ? `<meta property="og:url" content="${escHtml(url)}">` : '',
            '<meta property="og:locale" content="ko_KR">',
            image ? `<meta property="og:image" content="${escHtml(image)}">` : '',
            `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
            published ? `<meta property="article:published_time" content="${published}">` : '',
            modified ? `<meta property="article:modified_time" content="${modified}">` : '',
            ...tags.map(t => `<meta property="article:tag" content="${escHtml(t)}">`),
            type === 'article' ? `<script type="application/ld+json">${JSON.stringify({
                '@context': 'https://schema.org',
                '@type': 'BlogPosting',
                headline: title,
                description: description || undefined,
                datePublished: published || undefined,
                dateModified: modified || undefined,
                author: author ? { '@type': 'Person', name: author } : undefined,
                image: image || undefined,
                mainEntityOfPage: url || undefined,
                keywords: tags.length ? tags.join(', ') : undefined,
            }).replace(/</g, '\\u003c')}</script>` : '',
        ].filter(Boolean).join('\n    ');
        return template
            .replace(/(<!--[^>]*?ghp_build\.js[\s\S]*?-->\s*)?<script id="site-base">[\s\S]*?<\/script>/,
                `<base href="${escHtml(rootPath)}">\n    <script>document.documentElement.classList.add('js');</script>\n    <style>.js .prerender { display: none; }</style>`)
            .replace(/<title id="page-title">[\s\S]*?<\/title>/, () => head)
            .replace('<div id="markdown-container" class="markdown-body">',
                () => `<div id="markdown-container" class="markdown-body">\n<div class="prerender">\n${body || ''}\n</div>`);
    };

    // fresh output: a removed post must not leave its page behind
    const pagesDir = path.join(__dirname, 'p');
    fs.rmSync(pagesDir, { recursive: true, force: true });
    const write = (rel, html) => {
        const out = path.join(__dirname, rel);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, html);
    };

    const sitemap = [];
    for (const file of files) {
        const content = fs.readFileSync(path.join(docsDir, file.path), 'utf8');
        const fm = parseFrontmatter(content);
        const description = (fm.description || toPlainText(content, { excerpt: true }).slice(0, 160)).trim();
        const image = isRaster(file.thumbnail) && !/^https?:/i.test(file.thumbnail)
            ? abs('docs/' + encPath(resolveDocPath(file.path, file.thumbnail).path))
            : (/^https?:/i.test(file.thumbnail || '') && isRaster(file.thumbnail) ? file.thumbnail : null);
        const href = pageHref(file.path, false);
        const published = toIsoDate(file.date);
        const modified = toIsoDate(file.updated);
        write(pageFile(file.path, false), makePage({
            title: file.title || file.name,
            description,
            url: abs(href),
            type: 'article',
            image,
            published: published && published.toISOString(),
            modified: modified && modified.toISOString(),
            tags: fm.tags,
            author: fm.author || file.author || settings.authorName,
            body: `${crumbs(file.path, false)}\n<article>\n${renderBody(file.path, content)}\n</article>`
        }));
        sitemap.push({ loc: abs(href), lastmod: file.updated || file.date });
    }

    for (const folder of folders) {
        const title = folder.readmeTitle || folder.title || folder.name;
        let intro = `<h1>${escHtml(title)}</h1>`;
        if (folder.readme) {
            const content = fs.readFileSync(path.join(docsDir, folder.readme), 'utf8');
            intro = renderBody(folder.readme, content);
        }
        const list = folder.children.map(c =>
            `<li><a href="${pageHref(c.path, c.type === 'folder')}">${escHtml(c.title || c.name)}</a></li>`).join('\n');
        const descendants = flatten(folder.children).files;
        const href = pageHref(folder.path, true);
        write(pageFile(folder.path, true), makePage({
            title,
            description: folder.description || `${title}: ${descendants.map(f => f.title || f.name).slice(0, 5).join(', ')}`.slice(0, 160),
            url: abs(href),
            body: `${crumbs(folder.path, true)}\n<article>\n${intro}\n<ul>\n${list}\n</ul>\n</article>`
        }));
        const latest = descendants.map(f => f.updated || f.date).filter(Boolean).sort().pop();
        sitemap.push({ loc: abs(href), lastmod: latest });
    }

    // 404: GitHub Pages serves it for any unknown address; the app shows "Document Not Found"
    write('404.html', makePage({ title: 'Not Found', noindex: true, body: '' }));
    console.log(`Generated ${files.length} post pages, ${folders.length} folder pages and 404.html`);

    for (const name of ['sitemap.xml', 'rss.xml', 'robots.txt']) fs.rmSync(path.join(__dirname, name), { force: true });
    if (!siteUrl) return;

    const lastmods = files.map(f => f.updated || f.date).filter(Boolean).sort();
    sitemap.unshift({ loc: siteUrl, lastmod: lastmods[lastmods.length - 1] });
    fs.writeFileSync(path.join(__dirname, 'sitemap.xml'),
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        sitemap.map(u => `  <url><loc>${escHtml(u.loc)}</loc>${u.lastmod ? `<lastmod>${escHtml(String(u.lastmod).slice(0, 10))}</lastmod>` : ''}</url>`).join('\n') +
        '\n</urlset>\n');

    const recent = files.slice().sort((a, b) =>
        ((toIsoDate(b.date) || 0) - (toIsoDate(a.date) || 0)) || a.path.localeCompare(b.path)).slice(0, 20);
    const items = recent.map(f => {
        const link = abs(pageHref(f.path, false));
        const date = toIsoDate(f.date);
        const content = fs.readFileSync(path.join(docsDir, f.path), 'utf8');
        const fm = parseFrontmatter(content);
        const category = f.path.split('/').slice(0, -1).map((_, i, a) => folderLabel(f.path.split('/').slice(0, i + 1).join('/'))).join(' › ');
        return [
            '    <item>',
            `      <title>${escHtml(f.title || f.name)}</title>`,
            `      <link>${escHtml(link)}</link>`,
            `      <guid isPermaLink="true">${escHtml(link)}</guid>`,
            date ? `      <pubDate>${date.toUTCString()}</pubDate>` : '',
            category ? `      <category>${escHtml(category)}</category>` : '',
            `      <description>${escHtml(fm.description || toPlainText(content, { excerpt: true }).slice(0, 300))}</description>`,
            '    </item>'
        ].filter(Boolean).join('\n');
    });
    fs.writeFileSync(path.join(__dirname, 'rss.xml'), [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
        '  <channel>',
        `    <title>${escHtml(siteTitle)}</title>`,
        `    <link>${escHtml(siteUrl)}</link>`,
        `    <description>${escHtml(settings.siteDescription || siteTitle)}</description>`,
        '    <language>ko</language>',
        `    <atom:link href="${escHtml(siteUrl)}rss.xml" rel="self" type="application/rss+xml"/>`,
        recent[0] && toIsoDate(recent[0].date) ? `    <lastBuildDate>${toIsoDate(recent[0].date).toUTCString()}</lastBuildDate>` : '',
        ...items,
        '  </channel>',
        '</rss>',
        ''
    ].filter(Boolean).join('\n'));

    fs.writeFileSync(path.join(__dirname, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}sitemap.xml\n`);
    console.log(`Generated sitemap.xml (${sitemap.length} addresses), rss.xml (${items.length} posts), robots.txt for ${siteUrl}`);
}

async function run() {
    console.log('Building GitHub Pages static assets...');
    
    if (!fs.existsSync(docsDir)) {
        console.error('Error: docs directory not found at', docsDir);
        process.exit(1);
    }
    
    // 1. Build tree.json
    const tree = buildTree(docsDir);
    fs.writeFileSync(path.join(__dirname, 'tree.json'), JSON.stringify(tree, null, 2));
    console.log('Generated tree.json');

    // 2. Build search_index.json
    const searchIndex = buildSearchIndex(docsDir);
    fs.writeFileSync(path.join(__dirname, 'search_index.json'), JSON.stringify(searchIndex));
    console.log('Generated search_index.json');

    // 3. Pages for each post and folder, sitemap.xml, rss.xml, robots.txt, 404.html
    await buildPages(tree);
    
    console.log('Build complete.');
}

run().catch((error) => {
    console.error(error);
    process.exit(1);
});
