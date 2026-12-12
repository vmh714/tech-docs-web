/* ==========================================================================
   TECHNICAL DOCS READER - FULL HTML IFRAME APP SHELL (app.js)
   Zero-Dependency Shell Controller (Allman Brace Style)
   ========================================================================== */

let currentDocId = null;
let currentDocList = [];
let headingsList = [];
let loadRequestSeq = 0;

let currentFontSizeIndex = 1;
const FONT_SIZES = ['14px', '16px', '18px', '20px'];

/* ==========================================================================
   1. UTILITIES
   ========================================================================== */
function escapeHtml(str)
{
    if (!str)
    {
        return '';
    }
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function slugify(text)
{
    return text
        .toString()
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^\w\u00C0-\u024F\u1EA0-\u1EF9\-]+/g, '')
        .replace(/\-\-+/g, '-');
}

function getDocFrame()
{
    return document.getElementById('doc-frame');
}

function setLoadingOverlay(visible)
{
    const overlay = document.getElementById('doc-loading-overlay');
    if (overlay)
    {
        overlay.classList.toggle('visible', !!visible);
    }
}

/* ==========================================================================
   2. THEME & FONT SYNC WITH SAME-ORIGIN IFRAME
   ========================================================================== */
function syncThemeToFrame()
{
    const frame = getDocFrame();
    if (!frame || !frame.contentWindow)
    {
        return;
    }

    const theme = document.documentElement.getAttribute('data-theme') || 'dark';
    try
    {
        const iframeDoc = frame.contentDocument || frame.contentWindow.document;
        if (iframeDoc && iframeDoc.documentElement)
        {
            iframeDoc.documentElement.setAttribute('data-theme', theme);
        }
    }
    catch (err)
    {
        console.warn('Unable to access iframe DOM for theme attribute:', err);
    }

    try
    {
        frame.contentWindow.postMessage({ type: 'techdocs:theme', theme: theme }, window.location.origin);
    }
    catch (err)
    {
        frame.contentWindow.postMessage({ type: 'techdocs:theme', theme: theme }, '*');
    }
}

function syncFontSizeToFrame()
{
    const frame = getDocFrame();
    if (!frame || !frame.contentWindow)
    {
        return;
    }

    const size = FONT_SIZES[currentFontSizeIndex] || '16px';
    try
    {
        const iframeDoc = frame.contentDocument || frame.contentWindow.document;
        if (iframeDoc && iframeDoc.documentElement)
        {
            const root = iframeDoc.documentElement;
            if (root.hasAttribute('data-techdocs-compiled') || root.hasAttribute('data-techdocs-scalable'))
            {
                root.style.fontSize = size;
            }
        }
    }
    catch (err)
    {
        console.warn('Unable to apply font size inside iframe:', err);
    }

    try
    {
        frame.contentWindow.postMessage({ type: 'techdocs:fontsize', fontSize: size }, window.location.origin);
    }
    catch (err)
    {
        frame.contentWindow.postMessage({ type: 'techdocs:fontsize', fontSize: size }, '*');
    }
}

/* ==========================================================================
   3. DOCUMENT LOADING & PREFETCH CONTROLLER
   ========================================================================== */
function updateShellToolbarMeta(item)
{
    const tagLower = (item.tag || '').toLowerCase();
    const tagClass = (tagLower.includes('linux') || tagLower.includes('tlpi') || tagLower.includes('eldd') || tagLower.includes('ldd3'))
        ? 'tag-linux'
        : 'tag-cpp';

    const tagEl = document.getElementById('doc-tag');
    if (tagEl)
    {
        if (item.origin === 'generated-index')
        {
            tagEl.style.display = 'none';
        }
        else
        {
            tagEl.style.display = '';
            tagEl.className = 'doc-tag ' + tagClass;
            tagEl.textContent = item.tag || 'DOC';
        }
    }

    const fmtEl = document.getElementById('doc-format-badge');
    if (fmtEl)
    {
        fmtEl.style.display = 'none';
    }

    const readTimeEl = document.getElementById('doc-read-time');
    if (readTimeEl)
    {
        if (typeof item.readMinutes === 'number' && typeof item.wordCount === 'number')
        {
            readTimeEl.textContent = `⏱️ ~${item.readMinutes} phút đọc (${item.wordCount.toLocaleString()} từ)`;
        }
        else
        {
            readTimeEl.textContent = '⏱️ Full HTML';
        }
    }

    const titleEl = document.getElementById('doc-main-title');
    if (titleEl)
    {
        titleEl.textContent = item.title;
        titleEl.title = item.title;
    }
}

function prefetchAdjacentChapters(currentId)
{
    const ctx = getCurrentBookContext(currentId);
    const sequence = (ctx && Array.isArray(ctx.items)) ? ctx.items : currentDocList;
    const currentIndex = (ctx && typeof ctx.currentIndex === 'number')
        ? ctx.currentIndex
        : sequence.findIndex(d => d.id === currentId);

    if (currentIndex === -1 || !sequence.length)
    {
        return;
    }

    document.querySelectorAll('link[data-techdocs-prefetch="1"]').forEach(el =>
    {
        el.remove();
    });

    const version = (typeof window !== 'undefined' && window.DOCS_BUILD_VERSION) ? window.DOCS_BUILD_VERSION : '1';
    [currentIndex + 1, currentIndex - 1].forEach(idx =>
    {
        if (idx >= 0 && idx < sequence.length)
        {
            const item = sequence[idx];
            if (item && item.file)
            {
                const link = document.createElement('link');
                link.rel = 'prefetch';
                link.as = 'document';
                link.setAttribute('data-techdocs-prefetch', '1');
                link.href = encodeURI(item.file) + '?v=' + encodeURIComponent(version);
                document.head.appendChild(link);
            }
        }
    });
}

function loadDocument(docId)
{
    const targetItem = currentDocList.find(d => d.id === docId);
    if (!targetItem)
    {
        console.warn('Document not found:', docId);
        return;
    }

    loadRequestSeq++;
    currentDocId = docId;

    updateSidebarActiveState();
    updateShellToolbarMeta(targetItem);
    updateChapterNav(docId);

    closeSidebar();
    closeTocModal();

    const progressEl = document.getElementById('progress-bar');
    if (progressEl)
    {
        progressEl.style.width = '0%';
    }

    window.location.hash = '#/doc/' + docId;
    localStorage.setItem('techdocs_last_doc', docId);

    const frame = getDocFrame();
    if (!frame)
    {
        return;
    }

    const version = (typeof window !== 'undefined' && window.DOCS_BUILD_VERSION) ? window.DOCS_BUILD_VERSION : '1';
    const nextUrl = encodeURI(targetItem.file) + '?v=' + encodeURIComponent(version);
    frame.dataset.expectedSeq = String(loadRequestSeq);

    setLoadingOverlay(true);
    frame.src = nextUrl;

    prefetchAdjacentChapters(docId);
}

function openStandaloneTab()
{
    if (!currentDocId)
    {
        return;
    }
    const targetItem = currentDocList.find(d => d.id === currentDocId);
    if (!targetItem || !targetItem.file)
    {
        return;
    }
    const version = (typeof window !== 'undefined' && window.DOCS_BUILD_VERSION) ? window.DOCS_BUILD_VERSION : '1';
    window.open(encodeURI(targetItem.file) + '?v=' + encodeURIComponent(version), '_blank', 'noopener');
}

/* ==========================================================================
   4. IFRAME LOAD HOOK (TOC, PROGRESS, INTERNAL LINKS, SWIPE, KEYS)
   ========================================================================== */
function extractHeadingsFromFrame(iframeDoc)
{
    const headings = [];
    const root = iframeDoc.body || iframeDoc.documentElement;
    if (!root)
    {
        return headings;
    }

    root.querySelectorAll('h1, h2, h3, h4').forEach(h =>
    {
        if (h.classList.contains('doc-main-title'))
        {
            return;
        }
        const level = parseInt(h.tagName.substring(1), 10) || 2;
        const rawTitle = (h.textContent || '').trim();
        if (!rawTitle)
        {
            return;
        }
        if (!h.id)
        {
            h.id = 'sec-' + slugify(rawTitle) + '-' + (headings.length + 1);
        }
        headings.push({
            level: level,
            title: rawTitle,
            id: h.id
        });
    });

    return headings;
}

function handleInternalLink(targetCleanName)
{
    const clean = (targetCleanName || '').replace(/\.(md|html|htm)$/i, '');
    const found = currentDocList.find(d =>
        d.id === clean ||
        d.id.endsWith('_' + clean) ||
        d.file.includes('/' + clean + '.') ||
        d.file.includes(clean)
    );
    if (found)
    {
        loadDocument(found.id);
    }
    else
    {
        console.warn('Internal doc link not found:', targetCleanName);
    }
}

function attachFrameInputListeners(iframeWin, iframeDoc)
{
    // Scroll Progress Bar synced from iframe viewport
    iframeWin.addEventListener('scroll', () =>
    {
        const docEl = iframeDoc.documentElement;
        const bodyEl = iframeDoc.body;
        const scrollTop = iframeWin.scrollY || docEl.scrollTop || (bodyEl ? bodyEl.scrollTop : 0);
        const scrollHeight = Math.max(docEl.scrollHeight, bodyEl ? bodyEl.scrollHeight : 0);
        const docHeight = scrollHeight - iframeWin.innerHeight;
        const bar = document.getElementById('progress-bar');
        if (bar && docHeight > 0)
        {
            const scrolled = (scrollTop / docHeight) * 100;
            bar.style.width = Math.min(100, Math.max(0, scrolled)) + '%';
        }
    }, { passive: true });

    // Intercept internal doc links inside iframe so navigation stays inside App Shell
    iframeDoc.addEventListener('click', (e) =>
    {
        const anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!anchor)
        {
            return;
        }

        const internalKey = anchor.getAttribute('data-internal-doc');
        if (internalKey)
        {
            e.preventDefault();
            handleInternalLink(internalKey);
            return;
        }

        const href = anchor.getAttribute('href') || '';
        if (!href || href.startsWith('#') || /^(https?:|mailto:|tel:|javascript:)/i.test(href))
        {
            return;
        }

        if (/\.(html|htm|md)$/i.test(href))
        {
            const cleanTarget = href.split('/').pop().replace(/\.(html|htm|md)$/i, '');
            const matched = currentDocList.find(d => d.id === cleanTarget || d.id.endsWith('_' + cleanTarget) || d.file.includes(cleanTarget));
            if (matched)
            {
                e.preventDefault();
                loadDocument(matched.id);
            }
        }
    });

    // Touch Swipe Left/Right inside iframe for Mobile Chapter Flipping
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    iframeWin.addEventListener('touchstart', (e) =>
    {
        if (e.touches.length !== 1)
        {
            return;
        }
        const target = e.target;
        if (target && target.closest && target.closest('pre, code, svg, canvas, table, .diagram-scroll, .svg-card, .mermaid-viewport, .table-wrapper, .interactive-widget, details, summary, button, a, input, select, textarea'))
        {
            touchStartX = 0;
            return;
        }

        const touch = e.touches[0];
        if (touch.clientX < 24 || touch.clientX > iframeWin.innerWidth - 24)
        {
            touchStartX = 0;
            return;
        }

        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        touchStartTime = Date.now();
    }, { passive: true });

    iframeWin.addEventListener('touchend', (e) =>
    {
        if (touchStartX === 0 || touchStartTime === 0)
        {
            return;
        }
        const touch = e.changedTouches[0];
        const diffX = touch.clientX - touchStartX;
        const diffY = touch.clientY - touchStartY;
        const elapsed = Date.now() - touchStartTime;

        touchStartX = 0;
        touchStartY = 0;
        touchStartTime = 0;

        if (elapsed > 600 || Math.abs(diffX) < 50 || Math.abs(diffX) <= Math.abs(diffY) * 1.3)
        {
            return;
        }

        if (diffX < 0)
        {
            navigateChapter(1, true);
        }
        else
        {
            navigateChapter(-1, true);
        }
    }, { passive: true });

    // ArrowLeft / ArrowRight inside iframe on Desktop
    iframeWin.addEventListener('keydown', (e) =>
    {
        const activeTag = iframeDoc.activeElement ? iframeDoc.activeElement.tagName.toLowerCase() : '';
        if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select')
        {
            return;
        }
        if (e.key === 'ArrowLeft')
        {
            navigateChapter(-1, false);
        }
        else if (e.key === 'ArrowRight')
        {
            navigateChapter(1, false);
        }
    });
}

function onDocFrameLoad()
{
    setLoadingOverlay(false);

    const frame = getDocFrame();
    if (!frame || !frame.contentWindow)
    {
        return;
    }

    syncThemeToFrame();
    syncFontSizeToFrame();

    try
    {
        const iframeWin = frame.contentWindow;
        const iframeDoc = frame.contentDocument || iframeWin.document;
        if (!iframeDoc)
        {
            return;
        }

        headingsList = extractHeadingsFromFrame(iframeDoc);
        buildToc();
        attachFrameInputListeners(iframeWin, iframeDoc);
    }
    catch (err)
    {
        console.warn('Iframe inspection restricted:', err);
        headingsList = [];
        buildToc();
    }
}

/* ==========================================================================
   5. CHAPTER NAVIGATION CONTROLLER & NUMBER PALETTE
   ========================================================================== */
function getCurrentBookContext(docId)
{
    if (typeof DOCS_MANIFEST === 'undefined')
    {
        return null;
    }

    for (let c = 0; c < DOCS_MANIFEST.length; c++)
    {
        const cat = DOCS_MANIFEST[c];
        const idx = cat.items.findIndex(item => item.id === docId);
        if (idx !== -1)
        {
            return {
                category: cat,
                items: cat.items,
                currentIndex: idx,
                currentItem: cat.items[idx]
            };
        }
    }
    return null;
}

function extractShortChapterLabel(item)
{
    if (!item)
    {
        return '';
    }
    const fn = item.file.toLowerCase();
    const base = fn.split('/').pop();
    if (base === 'index.html' || base === 'index.htm' || base === 'index.md' || base === '_index.html')
    {
        return 'Mục Lục (Index)';
    }
    if (base.includes('learn_summary'))
    {
        return 'Tóm Tắt (Summary)';
    }
    if (base.includes('frontmatter'))
    {
        return 'Lời Mở Đầu';
    }

    const m = base.match(/ch(\d+)([a-z]?)/);
    if (m)
    {
        return `Chương ${m[1].padStart(2, '0')}${m[2]}`;
    }
    const mDec = base.match(/^(\d+\.\d+)_/);
    if (mDec)
    {
        return `Bài ${mDec[1]}`;
    }
    const m2 = base.match(/^(\d{1,2})([a-z]?)_/);
    if (m2)
    {
        const pad = m2[1].padStart(2, '0') + m2[2];
        return item.origin === 'native-html' ? `Bài ${pad}` : `Module ${pad}`;
    }
    return item.title;
}

function updateChapterNav(docId)
{
    const ctx = getCurrentBookContext(docId);
    if (!ctx)
    {
        return;
    }

    const shortLabel = extractShortChapterLabel(ctx.currentItem);
    const totalItems = ctx.items.length;
    const currentNum = ctx.currentIndex + 1;
    const labelText = `${shortLabel} (${currentNum}/${totalItems})`;

    const labelEl = document.getElementById('current-chap-label');
    if (labelEl)
    {
        labelEl.textContent = labelText;
    }

    const isFirst = ctx.currentIndex === 0;
    const isLast = ctx.currentIndex === totalItems - 1;

    const prevBtn = document.getElementById('btn-chap-prev');
    if (prevBtn)
    {
        prevBtn.disabled = isFirst;
    }

    const nextBtn = document.getElementById('btn-chap-next');
    if (nextBtn)
    {
        nextBtn.disabled = isLast;
    }
}

function navigateChapter(delta, isSwipe = false)
{
    const ctx = getCurrentBookContext(currentDocId);
    if (!ctx)
    {
        return;
    }

    const targetIndex = ctx.currentIndex + delta;
    if (targetIndex >= 0 && targetIndex < ctx.items.length)
    {
        const targetDoc = ctx.items[targetIndex];
        if (isSwipe)
        {
            const arrow = delta > 0 ? '➔' : '←';
            showSwipeToast(`${arrow} ${extractShortChapterLabel(targetDoc)}`);
        }
        loadDocument(targetDoc.id);
    }
    else if (isSwipe)
    {
        showSwipeToast(delta > 0 ? 'Đã ở chương cuối cuốn sách' : 'Đã ở chương đầu cuốn sách');
    }
}

function toggleChapterModal()
{
    const modal = document.getElementById('chapter-modal');
    const backdrop = document.getElementById('chapter-backdrop');
    if (!modal)
    {
        return;
    }

    if (modal.classList.contains('open'))
    {
        closeChapterModal();
    }
    else
    {
        renderChapterGrid();
        modal.classList.add('open');
        if (backdrop)
        {
            backdrop.classList.add('active');
        }
        document.body.style.overflow = 'hidden';
    }
}

function closeChapterModal()
{
    const modal = document.getElementById('chapter-modal');
    const backdrop = document.getElementById('chapter-backdrop');
    if (modal)
    {
        modal.classList.remove('open');
    }
    if (backdrop)
    {
        backdrop.classList.remove('active');
    }
    document.body.style.overflow = '';
}

function renderChapterGrid()
{
    const container = document.getElementById('chapter-grid-container');
    const tagEl = document.getElementById('chapter-modal-book-tag');
    if (!container)
    {
        return;
    }

    const ctx = getCurrentBookContext(currentDocId);
    if (!ctx)
    {
        return;
    }

    if (tagEl)
    {
        tagEl.textContent = ctx.category.category.replace(/^\d+\.\s*/, '');
    }

    let html = '';
    let docSeq = 0;
    ctx.items.forEach(item =>
    {
        const base = item.file.toLowerCase().split('/').pop();
        let btnText = '';
        let isSpecial = false;

        if (base === 'index.html' || base === 'index.htm' || base === 'index.md' || base === '_index.html')
        {
            btnText = 'Mục Lục';
            isSpecial = true;
        }
        else if (base.includes('learn_summary'))
        {
            btnText = 'Tổng Quan';
            isSpecial = true;
        }
        else if (base.includes('frontmatter'))
        {
            btnText = 'Lời Tựa';
            isSpecial = true;
        }
        else
        {
            docSeq++;
            const m = base.match(/ch(\d+)([a-z]?)/);
            const mDec = base.match(/^(\d+\.\d+)_/);
            const mNum = base.match(/^(\d{1,2})([a-z]?)_/);
            if (m)
            {
                btnText = m[1].padStart(2, '0') + m[2];
            }
            else if (mDec)
            {
                btnText = mDec[1];
            }
            else if (mNum)
            {
                btnText = mNum[1].padStart(2, '0') + mNum[2];
            }
            else
            {
                btnText = String(docSeq).padStart(2, '0');
            }
        }

        const specialClass = isSpecial ? 'special-btn' : '';
        const activeClass = (item.id === currentDocId) ? 'active' : '';

        html += `
            <button class="chap-grid-btn ${specialClass} ${activeClass}"
                    title="${escapeHtml(item.title)}"
                    onclick="selectChapterFromGrid('${item.id}')">
                ${btnText}
            </button>
        `;
    });

    container.innerHTML = html;
}

function selectChapterFromGrid(docId)
{
    closeChapterModal();
    loadDocument(docId);
}

function showSwipeToast(message)
{
    let toast = document.getElementById('swipe-toast');
    if (!toast)
    {
        toast = document.createElement('div');
        toast.id = 'swipe-toast';
        toast.className = 'swipe-toast';
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('visible');

    if (window.swipeToastTimeout)
    {
        clearTimeout(window.swipeToastTimeout);
    }
    window.swipeToastTimeout = setTimeout(() =>
    {
        toast.classList.remove('visible');
    }, 1500);
}

/* ==========================================================================
   6. TOC MODAL CONTROLLER (CROSS-FRAME SCROLL)
   ========================================================================== */
function buildToc()
{
    const tocContainer = document.getElementById('toc-list');
    if (!tocContainer)
    {
        return;
    }

    if (headingsList.length === 0)
    {
        tocContainer.innerHTML = '<p style="color: var(--text-tertiary); font-size: 0.85rem; padding: 10px;">Không có đề mục con.</p>';
        return;
    }

    let html = '';
    headingsList.forEach(h =>
    {
        const depthClass = h.level === 1 ? 'depth-1' : (h.level === 2 ? 'depth-2' : 'depth-3');
        html += `<a href="javascript:void(0)" class="toc-link ${depthClass}" onclick="scrollToHeading('${h.id}')">${escapeHtml(h.title)}</a>`;
    });
    tocContainer.innerHTML = html;
}

function scrollToHeading(id)
{
    const frame = getDocFrame();
    closeTocModal();
    if (!frame || !frame.contentWindow)
    {
        return;
    }
    try
    {
        const iframeDoc = frame.contentDocument || frame.contentWindow.document;
        const target = iframeDoc ? iframeDoc.getElementById(id) : null;
        if (target)
        {
            target.scrollIntoView({ behavior: 'smooth' });
        }
    }
    catch (err)
    {
        console.warn('Cannot scroll heading inside iframe:', err);
    }
}

/* ==========================================================================
   7. SIDEBAR NAVIGATION TREE & SEARCH
   ========================================================================== */
function initSidebar()
{
    const navContent = document.getElementById('sidebar-content');
    if (!navContent || typeof DOCS_MANIFEST === 'undefined')
    {
        return;
    }

    currentDocList = [];
    DOCS_MANIFEST.forEach(cat =>
    {
        cat.items.forEach(item =>
        {
            currentDocList.push(item);
        });
    });

    renderBookCards();
}

function renderBookCards()
{
    const navContent = document.getElementById('sidebar-content');
    if (!navContent || typeof DOCS_MANIFEST === 'undefined')
    {
        return;
    }

    let html = `
        <div class="sidebar-section-title">📚 TỦ SÁCH & TÀI LIỆU</div>
        <div class="book-menu-list">
    `;

    DOCS_MANIFEST.forEach(cat =>
    {
        const totalItems = cat.items.length;
        const isActive = isCurrentDocInBook(cat.id);
        const unitLabel = (cat.id === 'tlpi' || cat.id === 'eldd' || cat.id === 'ldd3') ? 'chương' : 'tài liệu';

        html += `
            <div class="book-menu-card ${isActive ? 'active' : ''}" data-book-id="${cat.id}" onclick="selectBook('${cat.id}')">
                <div class="book-card-header">
                    <span class="book-card-icon">${cat.icon}</span>
                    <span class="book-card-badge">${totalItems} ${unitLabel}</span>
                </div>
                <div class="book-card-title">${escapeHtml(cat.category)}</div>
                <div class="book-card-desc">${escapeHtml(cat.desc)}</div>
                <div class="book-card-action">
                    <span>📖 Mở Mục Lục Sách</span>
                    <span class="action-arrow">›</span>
                </div>
            </div>
        `;
    });

    html += `</div>`;
    navContent.innerHTML = html;
}

function updateSidebarActiveState()
{
    const searchInput = document.getElementById('sidebar-filter-input');
    if (searchInput && searchInput.value.trim())
    {
        const items = document.querySelectorAll('.sidebar .nav-item[data-id]');
        items.forEach(el =>
        {
            el.classList.toggle('active', el.getAttribute('data-id') === currentDocId);
        });
        return;
    }

    const cards = document.querySelectorAll('.book-menu-card[data-book-id]');
    if (!cards || cards.length === 0)
    {
        renderBookCards();
        return;
    }

    cards.forEach(card =>
    {
        const bookId = card.getAttribute('data-book-id');
        card.classList.toggle('active', !!isCurrentDocInBook(bookId));
    });
}

function isCurrentDocInBook(catId)
{
    if (!currentDocId || typeof DOCS_MANIFEST === 'undefined')
    {
        return false;
    }
    const cat = DOCS_MANIFEST.find(c => c.id === catId);
    return cat && cat.items.some(item => item.id === currentDocId);
}

function selectBook(catId)
{
    const cat = DOCS_MANIFEST.find(c => c.id === catId);
    if (!cat || cat.items.length === 0)
    {
        return;
    }
    loadDocument(cat.items[0].id);
    closeSidebar();
    updateSidebarActiveState();
}

function filterDocs(query)
{
    const q = query.toLowerCase().trim();
    const navContent = document.getElementById('sidebar-content');
    if (!navContent)
    {
        return;
    }

    if (!q)
    {
        renderBookCards();
        return;
    }

    const matches = currentDocList.filter(item =>
        item.title.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q) ||
        (item.keywords && item.keywords.toLowerCase().includes(q))
    );

    let html = `
        <div class="sidebar-section-title">🔍 KẾT QUẢ TÌM KIẾM (${matches.length})</div>
        <div class="search-results-list">
    `;

    if (matches.length === 0)
    {
        html += `<p style="padding: 16px; color: var(--text-tertiary); font-size: 0.86rem;">Không tìm thấy bài viết nào khớp với "${escapeHtml(query)}".</p>`;
    }
    else
    {
        matches.forEach(item =>
        {
            const activeClass = (item.id === currentDocId) ? 'active' : '';
            html += `
                <a class="nav-item ${activeClass}" data-id="${item.id}" onclick="loadDocument('${item.id}')">
                    <span class="item-title">${escapeHtml(item.title)}</span>
                </a>
            `;
        });
    }

    html += `</div>`;
    navContent.innerHTML = html;
}

/* ==========================================================================
   8. UI CONTROLLERS (SIDEBAR, TOC MODAL, THEMES, FONT SIZING, KEYBOARD)
   ========================================================================== */
function toggleSidebar()
{
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    if (!sidebar || !backdrop)
    {
        return;
    }

    const isMobile = window.innerWidth <= 900;
    if (isMobile)
    {
        if (sidebar.classList.contains('open'))
        {
            closeSidebar();
        }
        else
        {
            sidebar.classList.add('open');
            backdrop.classList.add('active');
            document.body.style.overflow = 'hidden';
        }
        return;
    }

    // Desktop web (> 900px): collapse/expand fixed sidebar without backdrop
    const isCollapsed = document.body.classList.toggle('sidebar-collapsed');
    sidebar.classList.remove('open');
    backdrop.classList.remove('active');
    document.body.style.overflow = '';
    localStorage.setItem('techdocs_sidebar_collapsed', isCollapsed ? '1' : '0');
}

function closeSidebar()
{
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    if (sidebar)
    {
        sidebar.classList.remove('open');
    }
    if (backdrop)
    {
        backdrop.classList.remove('active');
    }
    document.body.style.overflow = '';
}

function toggleTocModal()
{
    const tocModal = document.getElementById('toc-modal');
    if (!tocModal)
    {
        return;
    }
    if (tocModal.classList.contains('open'))
    {
        closeTocModal();
    }
    else
    {
        tocModal.classList.add('open');
    }
}

function closeTocModal()
{
    const tocModal = document.getElementById('toc-modal');
    if (tocModal)
    {
        tocModal.classList.remove('open');
    }
}

function changeFontSize(delta)
{
    currentFontSizeIndex = Math.max(0, Math.min(FONT_SIZES.length - 1, currentFontSizeIndex + delta));
    const size = FONT_SIZES[currentFontSizeIndex];
    document.documentElement.style.fontSize = size;
    localStorage.setItem('techdocs_font_size', currentFontSizeIndex);
    syncFontSizeToFrame();
}

function toggleTheme()
{
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('techdocs_theme', newTheme);

    const themeBtn = document.getElementById('btn-theme-toggle');
    if (themeBtn)
    {
        themeBtn.textContent = newTheme === 'dark' ? '🌙' : '☀️';
    }

    syncThemeToFrame();
}

/* ==========================================================================
   9. APPLICATION INITIALIZATION
   ========================================================================== */
window.addEventListener('DOMContentLoaded', () =>
{
    initSidebar();

    const savedTheme = localStorage.getItem('techdocs_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);
    const themeBtn = document.getElementById('btn-theme-toggle');
    if (themeBtn)
    {
        themeBtn.textContent = savedTheme === 'dark' ? '🌙' : '☀️';
    }

    const savedFontSize = localStorage.getItem('techdocs_font_size');
    if (savedFontSize !== null)
    {
        const parsedIdx = parseInt(savedFontSize, 10);
        if (!Number.isNaN(parsedIdx) && FONT_SIZES[parsedIdx])
        {
            currentFontSizeIndex = parsedIdx;
            document.documentElement.style.fontSize = FONT_SIZES[currentFontSizeIndex];
        }
    }

    const frame = getDocFrame();
    if (frame)
    {
        frame.addEventListener('load', onDocFrameLoad);
    }

    // Restore desktop sidebar collapsed state
    if (window.innerWidth > 900 && localStorage.getItem('techdocs_sidebar_collapsed') === '1')
    {
        document.body.classList.add('sidebar-collapsed');
    }

    // Clean up mobile drawer backdrop when resizing to desktop
    window.addEventListener('resize', () =>
    {
        if (window.innerWidth > 900)
        {
            closeSidebar();
        }
    });

    window.addEventListener('keydown', (e) =>
    {
        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select')
        {
            return;
        }

        const chapterModal = document.getElementById('chapter-modal');
        if (chapterModal && chapterModal.classList.contains('open'))
        {
            if (e.key === 'Escape')
            {
                closeChapterModal();
            }
            return;
        }

        if (e.key === 'ArrowLeft')
        {
            navigateChapter(-1, false);
        }
        else if (e.key === 'ArrowRight')
        {
            navigateChapter(1, false);
        }
    });

    const hash = window.location.hash;
    let initialDocId = null;
    if (hash && hash.startsWith('#/doc/'))
    {
        initialDocId = hash.replace('#/doc/', '');
    }
    else
    {
        initialDocId = localStorage.getItem('techdocs_last_doc');
    }

    if (!initialDocId || !currentDocList.some(d => d.id === initialDocId))
    {
        initialDocId = currentDocList[0] ? currentDocList[0].id : null;
    }

    if (initialDocId)
    {
        loadDocument(initialDocId);
    }

    window.addEventListener('hashchange', () =>
    {
        const newHash = window.location.hash;
        if (newHash.startsWith('#/doc/'))
        {
            const targetId = newHash.replace('#/doc/', '');
            if (targetId !== currentDocId)
            {
                loadDocument(targetId);
            }
        }
    });
});
