const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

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

function run() {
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
    
    console.log('Build complete.');
}

run();

