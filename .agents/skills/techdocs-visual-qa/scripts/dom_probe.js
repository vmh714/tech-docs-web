() =>
{
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const docEl = document.documentElement;
  const scrollWidth = docEl.scrollWidth;
  const horizontalOverflow = Math.round(scrollWidth - vw);

  const describeEl = (el) =>
  {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim()
      ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}`
      : '';
    return `${tag}${id}${cls}`;
  };

  // Detect elements visually protruding past the right viewport edge (ignoring scrollable wrappers' clipped children)
  const overflowingElements = [];
  const isInsideHorizontalScroller = (el) =>
  {
    let cur = el.parentElement;
    while (cur && cur !== document.body)
    {
      const ox = getComputedStyle(cur).overflowX;
      if (ox === 'auto' || ox === 'scroll' || ox === 'clip' || ox === 'hidden')
      {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  for (const el of document.querySelectorAll('body *'))
  {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0)
    {
      continue;
    }
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden')
    {
      continue;
    }
    if (rect.right > vw + 1 && !isInsideHorizontalScroller(el))
    {
      overflowingElements.push({
        selector: describeEl(el),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        overflowPx: Math.round(rect.right - vw),
        text: (el.textContent || '').trim().slice(0, 40)
      });
    }
  }
  overflowingElements.sort((a, b) => b.overflowPx - a.overflowPx);

  // Nested Scrollbars Audit (catches floating inner scrollbars inside wide viewports)
  const nestedScrollbars = [];
  for (const el of document.querySelectorAll('aside, nav, .toc-right, .sidebar-left, div'))
  {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden')
    {
      continue;
    }
    const oy = style.overflowY;
    if (oy !== 'auto' && oy !== 'scroll')
    {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0)
    {
      continue;
    }
    if (el.scrollHeight <= el.clientHeight + 8)
    {
      continue;
    }
    nestedScrollbars.push({
      selector: describeEl(el),
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      width: Math.round(rect.width),
      distFromRightEdge: Math.round(vw - rect.right),
      scrollHeight: Math.round(el.scrollHeight),
      clientHeight: Math.round(el.clientHeight),
      scrollbarWidth: Math.round(el.offsetWidth - el.clientWidth),
      floatingMidScreen: (vw - rect.right) > 80 && rect.left > 80
    });
  }

  // Layout Balance Audit (desktop >= 1200px)
  let layoutBalance = null;
  if (vw >= 1200)
  {
    const shell = document.querySelector('.layout-shell');
    const shellRect = shell ? shell.getBoundingClientRect() : null;
    const tocRight = document.querySelector('.toc-right');
    const tocVisible = Boolean(tocRight && getComputedStyle(tocRight).display !== 'none' && tocRight.getBoundingClientRect().width > 0);
    const tocRightRect = tocVisible && tocRight ? tocRight.getBoundingClientRect() : null;
    const tocItems = tocVisible && tocRight ? Array.from(tocRight.querySelectorAll('.toc-item')) : [];
    let wrappedTocItems = 0;
    for (const item of tocItems)
    {
      const lineH = Number.parseFloat(getComputedStyle(item).lineHeight) || 18;
      const rect = item.getBoundingClientRect();
      if (rect.height >= lineH * 2.6)
      {
        wrappedTocItems++;
      }
    }
    const sidebar = document.querySelector('.sidebar-left');
    const sidebarVisible = Boolean(sidebar && getComputedStyle(sidebar).display !== 'none' && sidebar.getBoundingClientRect().width > 0);
    const sidebarRect = sidebarVisible && sidebar ? sidebar.getBoundingClientRect() : null;
    const sidebarItems = sidebarVisible && sidebar ? Array.from(sidebar.querySelectorAll('.chapter-link')) : [];
    let wrappedSidebarItems = 0;
    for (const item of sidebarItems)
    {
      const lineH = Number.parseFloat(getComputedStyle(item).lineHeight) || 18;
      const rect = item.getBoundingClientRect();
      if (rect.height >= lineH * 2.6)
      {
        wrappedSidebarItems++;
      }
    }

    layoutBalance = {
      shellWidth: shellRect ? Math.round(shellRect.width) : null,
      leftGap: shellRect ? Math.round(shellRect.left) : null,
      rightGap: shellRect ? Math.round(vw - shellRect.right) : null,
      sidebarWidth: sidebarRect ? Math.round(sidebarRect.width) : null,
      sidebarDistFromLeft: sidebarRect ? Math.round(sidebarRect.left) : null,
      tocRightVisible: tocVisible,
      tocRightWidth: tocRightRect ? Math.round(tocRightRect.width) : null,
      tocRightDistFromRight: tocRightRect ? Math.round(vw - tocRightRect.right) : null,
      tocItemCount: tocItems.length,
      wrappedTocItems,
      sidebarItemCount: sidebarItems.length,
      wrappedSidebarItems
    };
  }

  // SVG Audit inside article prose
  const proseSvgs = Array.from(document.querySelectorAll('.prose svg'));
  const svgIssues = [];
  const hardcodeRegex = /^#[0-9a-fA-F]{3,8}$|^rgb\(/;
  const markerIds = new Map();

  for (let i = 0; i < proseSvgs.length; i++)
  {
    const svg = proseSvgs[i];
    const rect = svg.getBoundingClientRect();
    const container = svg.closest('.diagram-wrap, .diagram-card, .prose, article') || document.body;
    const cRect = container.getBoundingClientRect();
    const viewBox = svg.getAttribute('viewBox');
    let vbWidth = null;
    if (viewBox)
    {
      const parts = viewBox.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && !Number.isNaN(parts[2]))
      {
        vbWidth = parts[2];
      }
    }

    const hardcodedColors = [];
    for (const node of svg.querySelectorAll('[fill], [stroke]'))
    {
      for (const attr of ['fill', 'stroke'])
      {
        const val = (node.getAttribute(attr) || '').trim();
        if (val && val !== 'none' && val !== 'currentColor' && !val.startsWith('var(') && !val.startsWith('url(') && hardcodeRegex.test(val))
        {
          hardcodedColors.push(`${attr}=${val}`);
        }
      }
    }

    for (const m of svg.querySelectorAll('marker[id]'))
    {
      markerIds.set(m.id, (markerIds.get(m.id) || 0) + 1);
    }

    if (rect.width > cRect.width + 2 || (vbWidth && vbWidth > 420) || hardcodedColors.length > 0)
    {
      svgIssues.push({
        index: i,
        width: Math.round(rect.width),
        containerWidth: Math.round(cRect.width),
        viewBox,
        overflowsContainer: rect.width > cRect.width + 2,
        vbOver420: Boolean(vbWidth && vbWidth > 420),
        hardcodedColorCount: hardcodedColors.length,
        sampleColors: hardcodedColors.slice(0, 4)
      });
    }
  }

  const duplicateMarkerIds = Array.from(markerIds.entries())
    .filter(([, count]) => count > 1)
    .map(([id, count]) => ({ id, count }));

  // Table Audit (scan ALL .prose tables so unwrapped tables are caught!)
  const extractVisibleCellText = (cell) =>
  {
    const parts = [];
    const walk = (node) =>
    {
      if (node.nodeType === 3)
      {
        if (node.nodeValue)
        {
          parts.push(node.nodeValue);
        }
        return;
      }
      if (node.nodeType !== 1)
      {
        return;
      }
      if (node.classList?.contains('katex-mathml'))
      {
        return;
      }
      for (const child of node.childNodes)
      {
        walk(child);
      }
    };
    walk(cell);
    return parts.join('').replace(/\s+/g, ' ').trim();
  };

  const proseTables = Array.from(document.querySelectorAll('.prose table'));
  const tableAudit = proseTables.map((table, idx) =>
  {
    const wrap = table.closest('.table-wrap');
    const firstRow = table.querySelector('thead tr:first-child') || table.querySelector('tr:first-child');
    const firstRowCells = firstRow ? Array.from(firstRow.children) : [];
    const colCount = firstRowCells.length;
    const colWidths = firstRowCells.map((cell) => Math.round(cell.getBoundingClientRect().width));
    const nonZeroColWidths = colWidths.filter((w) => w > 0);
    const minColWidth = nonZeroColWidths.length > 0 ? Math.min(...nonZeroColWidths) : 0;
    const hasColgroup = Boolean(table.querySelector(':scope > colgroup'));
    const bodyRows = Array.from(table.querySelectorAll('tbody tr'));
    let crushedProseCols = 0;

    for (let colIdx = 0; colIdx < colCount; colIdx++)
    {
      const renderedW = colWidths[colIdx] ?? 0;
      if (renderedW === 0 || renderedW >= 145)
      {
        continue;
      }
      let maxVisibleLen = 0;
      for (const row of bodyRows)
      {
        const cell = row.children[colIdx];
        if (!cell)
        {
          continue;
        }
        const len = extractVisibleCellText(cell).length;
        if (len > maxVisibleLen)
        {
          maxVisibleLen = len;
        }
      }
      if (maxVisibleLen >= 45)
      {
        crushedProseCols++;
      }
    }

    let cellOverflowCount = 0;
    for (const cell of table.querySelectorAll('th, td'))
    {
      if (cell.scrollWidth > cell.clientWidth + 3)
      {
        cellOverflowCount++;
      }
    }

    const wRect = (wrap || table).getBoundingClientRect();
    const tRect = table.getBoundingClientRect();
    return {
      index: idx,
      cols: colCount,
      sized: table.dataset.tableSized === 'true',
      irregular: table.dataset.tableIrregular === 'true',
      hasTableWrap: Boolean(wrap),
      hasColgroup,
      colWidths,
      minColWidth,
      crushedProseCols,
      cellOverflowCount,
      wrapWidth: Math.round(wRect.width),
      tableWidth: Math.round(tRect.width),
      scrollsInternally: wrap ? wrap.scrollWidth > wrap.clientWidth + 1 : false,
      scrollRightAffordance: wrap ? wrap.dataset.scrollRight === 'true' : false,
      wrapOverflowsViewport: wRect.right > vw + 1
    };
  });

  // Code Block & KaTeX Audit
  const codeBlocks = Array.from(document.querySelectorAll('.code-block'));
  let overflowingCodeBlocks = 0;
  for (const cb of codeBlocks)
  {
    if (cb.getBoundingClientRect().right > vw + 1)
    {
      overflowingCodeBlocks++;
    }
  }
  const katexInlineCount = document.querySelectorAll('.katex').length;
  const katexDisplays = Array.from(document.querySelectorAll('.katex-display'));
  let overflowingKatexDisplays = 0;
  for (const kd of katexDisplays)
  {
    const parent = kd.closest('.prose, article') || document.body;
    if (kd.scrollWidth > parent.clientWidth + 2)
    {
      overflowingKatexDisplays++;
    }
  }
  const katexErrors = document.querySelectorAll('.katex-error').length;

  // Sticky Audit (desktop)
  let stickyAudit = null;
  if (vw > 820)
  {
    const prevY = window.scrollY;
    const maxScroll = Math.max(0, docEl.scrollHeight - vh);
    if (maxScroll > 200)
    {
      window.scrollTo({ top: Math.min(600, maxScroll), behavior: 'instant' });
      const sidebar = document.querySelector('.sidebar-left, .sidebar');
      const toc = document.querySelector('.toc-right');
      const topbar = document.querySelector('.topbar');
      stickyAudit = {
        testedAtScrollY: Math.round(window.scrollY),
        topbarPos: topbar ? getComputedStyle(topbar).position : null,
        topbarBottom: topbar ? Math.round(topbar.getBoundingClientRect().bottom) : null,
        sidebarPos: sidebar ? getComputedStyle(sidebar).position : null,
        sidebarTop: sidebar ? Math.round(sidebar.getBoundingClientRect().top) : null,
        tocPos: toc ? getComputedStyle(toc).position : null,
        tocTop: toc ? Math.round(toc.getBoundingClientRect().top) : null,
        htmlOverflowX: getComputedStyle(docEl).overflowX,
        bodyOverflowX: getComputedStyle(document.body).overflowX
      };
      window.scrollTo({ top: prevY, behavior: 'instant' });
    }
  }

  // Mobile Controls Audit
  let mobileControlsAudit = null;
  if (vw <= 820)
  {
    const topbar = document.querySelector('.topbar');
    const bottomBar = document.querySelector('.mobile-bottom-bar');
    const topbarTocBtn = document.querySelector('#btn-topbar-toc');
    const bodyStyle = getComputedStyle(document.body);
    const main = document.querySelector('main, .content-area, .article-shell');
    const mainStyle = main ? getComputedStyle(main) : null;
    const topbarButtons = topbar ? Array.from(topbar.querySelectorAll('button, a')).filter((el) => el.getBoundingClientRect().width > 0) : [];
    const topbarOverflow = topbar ? topbar.scrollWidth - topbar.clientWidth : 0;

    mobileControlsAudit = {
      topbarHeight: topbar ? Math.round(topbar.getBoundingClientRect().height) : 0,
      topbarOverflowPx: Math.round(topbarOverflow),
      visibleTopbarControls: topbarButtons.length,
      duplicateTopbarTocBtn: Boolean(topbarTocBtn && topbarTocBtn.getBoundingClientRect().width > 0),
      bottomBarVisible: Boolean(bottomBar && getComputedStyle(bottomBar).display !== 'none' && bottomBar.getBoundingClientRect().height > 0),
      bottomBarHeight: bottomBar ? Math.round(bottomBar.getBoundingClientRect().height) : 0,
      bodyPaddingBottom: bodyStyle.paddingBottom,
      mainPaddingBottom: mainStyle ? mainStyle.paddingBottom : null
    };
  }

  // Typography & Broken Media Audit (skip KaTeX internal zero-width vlist-s strut)
  const smallTexts = [];
  for (const el of document.querySelectorAll('p, a, li, td, th, button, span, code'))
  {
    if (el.classList?.contains('vlist-s'))
    {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0)
    {
      continue;
    }
    const text = (el.textContent || '').trim();
    if (!text)
    {
      continue;
    }
    const fs = Number.parseFloat(getComputedStyle(el).fontSize);
    if (fs < 11)
    {
      smallTexts.push({ selector: describeEl(el), fontSize: fs, text: text.slice(0, 30) });
    }
  }

  const brokenImages = Array.from(document.querySelectorAll('img'))
    .filter((img) => !img.complete || img.naturalWidth === 0)
    .map((img) => img.getAttribute('src') || '(no src)');

  const bodyBg = getComputedStyle(document.body).backgroundColor;
  const bodyColor = getComputedStyle(document.body).color;

  return {
    url: location.href,
    title: document.title,
    theme: docEl.dataset.theme || '(unset)',
    viewport: { width: vw, height: vh, dpr: window.devicePixelRatio },
    documentSize: { scrollWidth, scrollHeight: docEl.scrollHeight },
    horizontalOverflow,
    overflowingElements: overflowingElements.slice(0, 10),
    colors: { bodyBg, bodyColor },
    nestedScrollbars,
    layoutBalance,
    svgAudit: { count: proseSvgs.length, issueCount: svgIssues.length, issues: svgIssues.slice(0, 10), duplicateMarkerIds },
    tableAudit: { count: proseTables.length, tables: tableAudit.slice(0, 10) },
    codeAndMathAudit: {
      codeBlockCount: codeBlocks.length,
      overflowingCodeBlocks,
      katexInlineCount,
      katexDisplayCount: katexDisplays.length,
      overflowingKatexDisplays,
      katexErrors
    },
    stickyAudit,
    mobileControlsAudit,
    katexErrors,
    brokenImages,
    smallTextCount: smallTexts.length,
    smallTextSamples: smallTexts.slice(0, 6)
  };
}
