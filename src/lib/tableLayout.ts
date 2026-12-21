export interface TableColumnStats
{
  headerLen: number;
  headerMaxWordLen: number;
  bodyLengths: number[];
  maxTokenLen: number;
}

export interface TableLayoutPlan
{
  colPx: number[];
  colPct: number[];
  minWidthPx: number;
  shouldScrollMobile: boolean;
}

const EMPTY_COL_PX = 48;
const MOBILE_SCROLL_THRESHOLD_2COL = 390;
const MOBILE_SCROLL_THRESHOLD_MULTI = 332;
const IRREGULAR_MIN_W_FLOOR = 460;
const IRREGULAR_MIN_W_CAP = 960;
const IRREGULAR_PER_COL_PX = 130;

let resizeListenerBound = false;

function average(values: readonly number[]): number
{
  if (values.length === 0)
  {
    return 0;
  }

  let sum = 0;
  for (const val of values)
  {
    sum += val;
  }
  return sum / values.length;
}

function percentile(values: readonly number[], p: number): number
{
  if (values.length === 0)
  {
    return 0;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const pos = p * (sorted.length - 1);
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper)
  {
    return sorted[lower];
  }

  const fraction = pos - lower;
  return sorted[lower] * (1 - fraction) + sorted[upper] * fraction;
}

function clamp(value: number, min: number, max: number): number
{
  return Math.min(max, Math.max(min, value));
}

function computeMaxTokenLength(text: string): number
{
  if (text.length === 0)
  {
    return 0;
  }

  let maxWord = 0;
  for (const token of text.split(/\s+/))
  {
    if (token.length > maxWord)
    {
      maxWord = token.length;
    }
  }
  return maxWord;
}

function normalizePercentages(colPx: readonly number[], totalPx: number): number[]
{
  if (colPx.length === 0)
  {
    return [];
  }

  if (totalPx <= 0)
  {
    const equal = Math.floor((1000 / colPx.length));
    const tenths = colPx.map(() => equal);
    tenths[tenths.length - 1] += 1000 - equal * colPx.length;
    return tenths.map((t) => Number((t / 10).toFixed(1)));
  }

  const tenths = colPx.map((px) => Math.round((px / totalPx) * 1000));
  const sumTenths = tenths.reduce((sum, t) => sum + t, 0);
  tenths[tenths.length - 1] += 1000 - sumTenths;
  return tenths.map((t) => Number((t / 10).toFixed(1)));
}

/**
 * Computes content-aware pixel widths, normalized percentages, and mobile scroll behavior
 * for regular data tables. Pure and DOM-free for deterministic unit testing.
 */
export function computeColumnLayout(columns: readonly TableColumnStats[]): TableLayoutPlan
{
  const colCount = columns.length;
  if (colCount === 0)
  {
    return {
      colPx: [],
      colPct: [],
      minWidthPx: 0,
      shouldScrollMobile: false,
    };
  }

  const maxColPx = colCount === 2 ? 300 : 280;
  const colPx: number[] = [];

  for (const col of columns)
  {
    const isCompletelyEmpty = col.headerLen === 0 && col.bodyLengths.every((len) => len === 0);
    if (isCompletelyEmpty)
    {
      colPx.push(EMPTY_COL_PX);
      continue;
    }

    const hasBody = col.bodyLengths.length > 0;
    const mean = hasBody ? average(col.bodyLengths) : col.headerLen;
    const p85 = hasBody ? percentile(col.bodyLengths, 0.85) : col.headerLen;
    const effChars = 0.45 * mean + 0.55 * p85;

    const headerWordPx = Math.ceil(Math.min(col.headerMaxWordLen, 14) * 7.8 + 22);
    const headerFloorPx = Math.min(124, Math.max(58, Math.ceil(Math.min(col.headerLen, 22) * 5.2 + 20)));
    const tokenFloorPx = Math.min(188, Math.ceil(Math.min(col.maxTokenLen, 18) * 8.4 + 24));
    const isSingleTokenDominant = col.maxTokenLen >= effChars * 0.7 && effChars <= 40;

    let width: number;
    if (effChars <= 8 && col.headerLen <= 12)
    {
      width = Math.max(58, headerWordPx, headerFloorPx, Math.min(tokenFloorPx, 108));
    }
    else if (effChars <= 16)
    {
      width = Math.max(
        88,
        headerWordPx,
        headerFloorPx,
        Math.min(tokenFloorPx, 152),
        Math.min(138, Math.ceil(effChars * 8.2 + 28))
      );
    }
    else if (effChars <= 28)
    {
      width = Math.max(
        128,
        headerWordPx,
        headerFloorPx,
        Math.min(tokenFloorPx, 195),
        Math.min(205, Math.ceil(effChars * 7.2 + 34))
      );
    }
    else if (isSingleTokenDominant)
    {
      width = Math.min(
        205,
        Math.max(128, headerWordPx, headerFloorPx, tokenFloorPx, Math.ceil(Math.min(effChars, 22) * 7.6 + 28))
      );
    }
    else
    {
      width = Math.min(
        maxColPx,
        Math.max(190, headerWordPx, Math.ceil(145 + Math.sqrt(effChars) * 14))
      );
    }

    colPx.push(Math.round(clamp(width, EMPTY_COL_PX, maxColPx)));
  }

  const totalPx = colPx.reduce((sum, px) => sum + px, 0);
  const colPct = normalizePercentages(colPx, totalPx);
  const shouldScrollMobile = colCount === 2
    ? totalPx > MOBILE_SCROLL_THRESHOLD_2COL
    : totalPx > MOBILE_SCROLL_THRESHOLD_MULTI;

  return {
    colPx,
    colPct,
    minWidthPx: shouldScrollMobile ? Math.round(totalPx) : 0,
    shouldScrollMobile,
  };
}

/**
 * Extracts visible text inside a table cell while skipping hidden `.katex-mathml` LaTeX nodes.
 */
export function extractVisibleCellText(cell: Element): string
{
  const parts: string[] = [];

  const walk = (node: Node): void =>
  {
    if (node.nodeType === Node.TEXT_NODE)
    {
      if (node.nodeValue)
      {
        parts.push(node.nodeValue);
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE)
    {
      return;
    }

    const el = node as Element;
    if (el.classList.contains('katex-mathml'))
    {
      return;
    }

    for (const child of el.childNodes)
    {
      walk(child);
    }
  };

  walk(cell);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function getDirectTableRows(table: HTMLTableElement): { headerRow: HTMLTableRowElement | null; bodyRows: HTMLTableRowElement[] }
{
  let thead: HTMLTableSectionElement | null = null;
  const tbodies: HTMLTableSectionElement[] = [];
  const directRows: HTMLTableRowElement[] = [];

  for (const child of table.children)
  {
    const tag = child.tagName.toLowerCase();
    if (tag === 'thead' && !thead)
    {
      thead = child as HTMLTableSectionElement;
    }
    else if (tag === 'tbody')
    {
      tbodies.push(child as HTMLTableSectionElement);
    }
    else if (tag === 'tr')
    {
      directRows.push(child as HTMLTableRowElement);
    }
  }

  const getRowsFromSection = (section: Element): HTMLTableRowElement[] =>
    Array.from(section.children).filter(
      (child): child is HTMLTableRowElement => child.tagName.toLowerCase() === 'tr'
    );

  if (thead)
  {
    const theadRows = getRowsFromSection(thead);
    return {
      headerRow: theadRows[0] ?? null,
      bodyRows: [...tbodies.flatMap(getRowsFromSection), ...directRows],
    };
  }

  const candidateRows = tbodies.length > 0
    ? [...tbodies.flatMap(getRowsFromSection), ...directRows]
    : directRows;

  if (candidateRows.length === 0)
  {
    return { headerRow: null, bodyRows: [] };
  }

  const firstCells = getRowCells(candidateRows[0]);
  const allHeaderCells = firstCells.length > 0 && firstCells.every((c) => c.tagName.toLowerCase() === 'th');

  if (allHeaderCells)
  {
    return {
      headerRow: candidateRows[0],
      bodyRows: candidateRows.slice(1),
    };
  }

  return {
    headerRow: null,
    bodyRows: candidateRows,
  };
}

function getRowCells(row: HTMLTableRowElement): HTMLTableCellElement[]
{
  return Array.from(row.children).filter(
    (child): child is HTMLTableCellElement =>
    {
      const tag = child.tagName.toLowerCase();
      return tag === 'th' || tag === 'td';
    }
  );
}

function syncWrapScrollState(wrap: HTMLElement): void
{
  const canLeft = wrap.scrollLeft > 2;
  const canRight = wrap.scrollWidth - wrap.clientWidth - wrap.scrollLeft > 2;

  if (canLeft)
  {
    wrap.dataset.scrollLeft = 'true';
  }
  else
  {
    delete wrap.dataset.scrollLeft;
  }

  if (canRight)
  {
    wrap.dataset.scrollRight = 'true';
  }
  else
  {
    delete wrap.dataset.scrollRight;
  }
}

function bindWrapScrollAffordance(wrap: HTMLElement): void
{
  if (wrap.dataset.scrollBound !== 'true')
  {
    wrap.dataset.scrollBound = 'true';
    wrap.addEventListener('scroll', () => syncWrapScrollState(wrap), { passive: true });
  }
  syncWrapScrollState(wrap);
}

function ensureResizeListener(): void
{
  if (resizeListenerBound || typeof window === 'undefined')
  {
    return;
  }
  resizeListenerBound = true;
  window.addEventListener(
    'resize',
    () =>
    {
      for (const wrap of document.querySelectorAll<HTMLElement>('.table-wrap'))
      {
        syncWrapScrollState(wrap);
      }
    },
    { passive: true }
  );
}

/**
 * Wraps prose tables in `.table-wrap`, computes content-aware `<colgroup>` widths and
 * `--table-min-w` for regular tables, preserves auto-layout for irregular span tables,
 * and binds horizontal scroll-edge indicators.
 */
export function enhanceProseTables(root: ParentNode = document): void
{
  const tables = root.querySelectorAll<HTMLTableElement>('.prose table');
  if (tables.length === 0)
  {
    return;
  }

  for (const table of tables)
  {
    let wrap = table.closest<HTMLElement>('.table-wrap');
    if (!wrap)
    {
      wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    }

    const { headerRow, bodyRows } = getDirectTableRows(table);
    const headerCells = headerRow ? getRowCells(headerRow) : [];
    const bodyRowCells = bodyRows.map(getRowCells);
    const allRows = headerRow ? [headerCells, ...bodyRowCells] : bodyRowCells;

    let maxCols = 0;
    let hasSpan = false;
    for (const cells of allRows)
    {
      if (cells.length > maxCols)
      {
        maxCols = cells.length;
      }
      for (const cell of cells)
      {
        if (cell.colSpan > 1 || cell.rowSpan > 1)
        {
          hasSpan = true;
        }
      }
    }

    const hasRaggedRows = headerCells.length > 0 && bodyRowCells.some((cells) => cells.length > 0 && cells.length !== headerCells.length);
    const isIrregular = hasSpan || maxCols < 2 || hasRaggedRows;

    if (isIrregular)
    {
      delete table.dataset.tableSized;
      if (maxCols >= 2)
      {
        table.dataset.tableIrregular = 'true';
        if (maxCols >= 3)
        {
          const fallbackMinW = clamp(maxCols * IRREGULAR_PER_COL_PX, IRREGULAR_MIN_W_FLOOR, IRREGULAR_MIN_W_CAP);
          table.style.setProperty('--table-min-w', `${fallbackMinW}px`);
        }
        else
        {
          table.style.removeProperty('--table-min-w');
        }
      }
      else
      {
        delete table.dataset.tableIrregular;
        table.style.removeProperty('--table-min-w');
      }
      bindWrapScrollAffordance(wrap);
      continue;
    }

    const colCount = maxCols;
    const stats: TableColumnStats[] = [];

    for (let colIdx = 0; colIdx < colCount; colIdx++)
    {
      const headerCell = headerCells[colIdx];
      const headerText = headerCell ? extractVisibleCellText(headerCell) : '';
      let maxTokenLen = computeMaxTokenLength(headerText);
      const bodyLengths: number[] = [];

      for (const rowCells of bodyRowCells)
      {
        const cell = rowCells[colIdx];
        if (!cell)
        {
          bodyLengths.push(0);
          continue;
        }
        const text = extractVisibleCellText(cell);
        bodyLengths.push(text.length);
        const tokenLen = computeMaxTokenLength(text);
        if (tokenLen > maxTokenLen)
        {
          maxTokenLen = tokenLen;
        }
      }

      stats.push({
        headerLen: headerText.length,
        headerMaxWordLen: computeMaxTokenLength(headerText),
        bodyLengths,
        maxTokenLen,
      });
    }

    const plan = computeColumnLayout(stats);
    const existingColgroup = table.querySelector(':scope > colgroup');
    if (existingColgroup)
    {
      existingColgroup.remove();
    }

    const colgroup = document.createElement('colgroup');
    for (const pct of plan.colPct)
    {
      const col = document.createElement('col');
      col.style.width = `${pct}%`;
      colgroup.appendChild(col);
    }
    table.insertBefore(colgroup, table.firstChild);

    delete table.dataset.tableIrregular;
    table.dataset.tableSized = 'true';
    if (plan.minWidthPx > 0)
    {
      table.style.setProperty('--table-min-w', `${plan.minWidthPx}px`);
    }
    else
    {
      table.style.removeProperty('--table-min-w');
    }

    bindWrapScrollAffordance(wrap);
  }

  ensureResizeListener();
}
