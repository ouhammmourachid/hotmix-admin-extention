// ─────────────────────────────────────────────────────────────────────────────
//  Order Items Tooltip
// ─────────────────────────────────────────────────────────────────────────────

const TOOLTIP_ID     = 'hmx-items-tooltip';
const ATTR_PROCESSED = 'data-hmx-tooltip';

// ── Types ─────────────────────────────────────────────────────────────────────

interface OrderItemRecord {
  id: string;
  quantity?: number;
  product?: Record<string, unknown>;
  size?:    Record<string, unknown>;
  color?:   Record<string, unknown>;
  expand?:  Record<string, unknown>;
  [k: string]: unknown;
}

interface FetchResult {
  ok: boolean;
  status: number;
  data: OrderItemRecord | null;
  rawText: string;
  error?: string;
}

// ── Auth token discovery ──────────────────────────────────────────────────────

function findAuthToken(): string {
  const stores = [localStorage, sessionStorage];
  for (const store of stores) {
    try {
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (!key) continue;
        const raw = store.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          // PocketBase auth objects always have { token: "ey..." }
          if (parsed && typeof parsed.token === 'string' && parsed.token.startsWith('ey')) {
            console.log('[HotMix tooltip] Found auth token in', key);
            return parsed.token;
          }
        } catch { /* not JSON */ }
      }
    } catch { /* storage blocked */ }
  }
  console.warn('[HotMix tooltip] No PocketBase auth token found in storage');
  return '';
}

// ── API Fetching ──────────────────────────────────────────────────────────────

const itemCache = new Map<string, OrderItemRecord>();

async function fetchOrderItemRaw(id: string): Promise<FetchResult> {
  const origin = window.location.origin;
  const token  = findAuthToken();
  const url    = `${origin}/api/collections/order_items/records/${id}?expand=product,size,color`;

  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = token;

  try {
    const res = await fetch(url, { credentials: 'include', headers });
    const rawText = await res.text();
    console.log(`[HotMix tooltip] GET ${url} → ${res.status}`);
    console.log('[HotMix tooltip] Response body:', rawText.substring(0, 500));

    if (!res.ok) {
      return { ok: false, status: res.status, data: null, rawText };
    }

    let data: OrderItemRecord;
    try {
      data = JSON.parse(rawText) as OrderItemRecord;
    } catch (e) {
      return { ok: false, status: res.status, data: null, rawText, error: 'JSON parse failed' };
    }

    // Flatten PocketBase expand
    if (data.expand && typeof data.expand === 'object') {
      const exp = data.expand as Record<string, unknown>;
      for (const key of Object.keys(exp)) {
        (data as Record<string, unknown>)[key] = exp[key];
      }
    }

    return { ok: true, status: res.status, data, rawText };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[HotMix tooltip] fetch error:', msg);
    return { ok: false, status: 0, data: null, rawText: '', error: msg };
  }
}

async function fetchOrderItems(itemIds: string[]): Promise<OrderItemRecord[]> {
  const items: OrderItemRecord[] = [];

  for (const id of itemIds) {
    if (itemCache.has(id)) {
      items.push(itemCache.get(id)!);
      continue;
    }

    const result = await fetchOrderItemRaw(id);
    if (result.ok && result.data) {
      itemCache.set(id, result.data);
      items.push(result.data);
    }
  }

  return items;
}

// ── Tooltip DOM ───────────────────────────────────────────────────────────────

function getOrCreateTooltip(): HTMLElement {
  let el = document.getElementById(TOOLTIP_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = TOOLTIP_ID;
    el.setAttribute('role', 'tooltip');
    applyTooltipStyles(el);
    document.body.appendChild(el);
  }
  return el;
}

function applyTooltipStyles(el: HTMLElement) {
  Object.assign(el.style, {
    position:      'fixed',
    zIndex:        '2147483647',
    display:       'none',
    minWidth:      '240px',
    maxWidth:      '380px',
    background:    'linear-gradient(135deg, #1e1b2e 0%, #16213e 100%)',
    border:        '1px solid rgba(139,92,246,0.35)',
    borderRadius:  '12px',
    boxShadow:     '0 20px 40px rgba(0,0,0,0.5)',
    padding:       '0',
    fontFamily:    'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
    fontSize:      '13px',
    color:         '#e2e8f0',
    pointerEvents: 'none',
    overflow:      'hidden',
    transition:    'opacity 0.15s ease, transform 0.15s ease',
    opacity:       '0',
    transform:     'translateY(4px) scale(0.98)',
    lineHeight:    '1.5',
  });

  if (!document.getElementById('hmx-tooltip-styles')) {
    const s = document.createElement('style');
    s.id = 'hmx-tooltip-styles';
    s.textContent = `
      #${TOOLTIP_ID} .hmx-tt-header {
        background: linear-gradient(90deg,rgba(139,92,246,.25),rgba(59,130,246,.15));
        padding: 10px 14px 8px;
        border-bottom: 1px solid rgba(139,92,246,.2);
        display: flex; align-items: center; gap: 8px;
      }
      #${TOOLTIP_ID} .hmx-tt-icon {
        width:28px;height:28px;border-radius:8px;
        background:linear-gradient(135deg,#7c3aed,#3b82f6);
        display:flex;align-items:center;justify-content:center;flex-shrink:0;
      }
      #${TOOLTIP_ID} .hmx-tt-title {
        font-size:11px;font-weight:600;letter-spacing:.08em;
        text-transform:uppercase;color:rgba(139,92,246,.9);
      }
      #${TOOLTIP_ID} .hmx-tt-body {
        padding:10px 14px 12px;
        display:flex;flex-direction:column;gap:6px;
        max-height:340px;overflow-y:auto;
      }
      #${TOOLTIP_ID} .hmx-tt-item {
        background:rgba(255,255,255,.04);
        border:1px solid rgba(255,255,255,.07);
        border-radius:8px;padding:8px 10px;
      }
      #${TOOLTIP_ID} .hmx-tt-product-name {
        font-weight:600;font-size:13px;color:#f1f5f9;
        margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
      }
      #${TOOLTIP_ID} .hmx-tt-item-inner {
        display:flex;align-items:flex-start;gap:10px;
      }
      #${TOOLTIP_ID} .hmx-tt-thumb {
        width:56px;height:56px;border-radius:8px;
        object-fit:cover;flex-shrink:0;
        border:1px solid rgba(255,255,255,.1);
        background:rgba(255,255,255,.05);
      }
      #${TOOLTIP_ID} .hmx-tt-thumb-placeholder {
        width:56px;height:56px;border-radius:8px;flex-shrink:0;
        background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);
        display:flex;align-items:center;justify-content:center;
        color:rgba(148,163,184,.4);font-size:20px;
      }
      #${TOOLTIP_ID} .hmx-tt-info { flex:1;min-width:0; }
      #${TOOLTIP_ID} .hmx-tt-meta { display:flex;flex-wrap:wrap;gap:4px;margin-top:4px; }
      #${TOOLTIP_ID} .hmx-tt-badge {
        display:inline-flex;align-items:center;gap:4px;
        padding:2px 8px;border-radius:20px;font-size:11px;font-weight:500;white-space:nowrap;
      }
      #${TOOLTIP_ID} .badge-size  { background:rgba(59,130,246,.2);border:1px solid rgba(59,130,246,.3);color:#93c5fd; }
      #${TOOLTIP_ID} .badge-color { background:rgba(16,185,129,.15);border:1px solid rgba(16,185,129,.25);color:#6ee7b7; }
      #${TOOLTIP_ID} .badge-qty   { background:rgba(245,158,11,.15);border:1px solid rgba(245,158,11,.25);color:#fcd34d; }
      #${TOOLTIP_ID} .hmx-tt-dot {
        width:16px;height:16px;border-radius:50%;
        border:1px solid rgba(255,255,255,.3);display:inline-block;flex-shrink:0;
      }
      #${TOOLTIP_ID} .hmx-tt-loading {
        padding:16px 14px;display:flex;align-items:center;gap:8px;
        color:rgba(148,163,184,.8);font-size:12px;
      }
      #${TOOLTIP_ID} .hmx-tt-spinner {
        width:14px;height:14px;
        border:2px solid rgba(139,92,246,.3);border-top-color:#7c3aed;
        border-radius:50%;animation:hmxSpin .7s linear infinite;flex-shrink:0;
      }

      @keyframes hmxSpin { to { transform: rotate(360deg); } }
    `;
    document.head.appendChild(s);
  }
}

// ── Rendering ─────────────────────────────────────────────────────────────────

function resolveStr(obj: Record<string, unknown> | undefined, ...keys: string[]): string {
  if (!obj) return '';
  for (const k of keys) {
    const v = obj[k];
    if (v && typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

/** Build a PocketBase file URL for the first image of a product record */
function resolveProductImageUrl(productObj: Record<string, unknown> | undefined): string {
  if (!productObj) return '';

  const origin       = window.location.origin;
  const collectionId = resolveStr(productObj, 'collectionId', 'collectionName') || 'products';
  const recordId     = resolveStr(productObj, 'id');
  if (!recordId) return '';

  // Try common image field names; value may be a string or string[]
  const imageFields = ['images', 'image', 'photos', 'photo', 'thumbnail', 'thumbnails', 'cover', 'avatar', 'picture'];
  for (const field of imageFields) {
    const val = productObj[field];
    if (!val) continue;
    const filename = Array.isArray(val) ? (val[0] as string) : typeof val === 'string' ? val : '';
    if (filename) {
      return `${origin}/api/files/${collectionId}/${recordId}/${filename}?thumb=100x100`;
    }
  }
  return '';
}

function buildItemHTML(item: OrderItemRecord): string {
  // Try every plausible field name for product / size / color
  const productObj = (item.product ?? item['expand_product']) as Record<string, unknown> | undefined;
  const sizeObj    = (item.size    ?? item['expand_size'])    as Record<string, unknown> | undefined;
  const colorObj   = (item.color   ?? item['expand_color'])   as Record<string, unknown> | undefined;

  const productName =
    resolveStr(productObj, 'name', 'title', 'label') ||
    resolveStr(item as Record<string, unknown>, 'product_name', 'productName', 'product') ||
    '—';

  const sizeName =
    resolveStr(sizeObj, 'name', 'label', 'value', 'size') ||
    resolveStr(item as Record<string, unknown>, 'size_name', 'sizeName', 'size') ||
    '';

  const colorName =
    resolveStr(colorObj, 'name', 'label', 'color') ||
    resolveStr(item as Record<string, unknown>, 'color_name', 'colorName', 'color') ||
    '';

  const colorHex  = resolveStr(colorObj, 'hex', 'value', 'code', 'color') || '';

  const qty =
    item.quantity  !== undefined ? item.quantity  :
    item['qty']    !== undefined ? item['qty']    :
    item['amount'] !== undefined ? item['amount'] : null;

  const dotStyle = colorHex
    ? `background:${colorHex.startsWith('#') ? colorHex : '#' + colorHex}`
    : 'background:rgba(255,255,255,.25)';

  const safe = (s: string) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');

  const imgUrl     = resolveProductImageUrl(productObj);
  const thumbHTML  = imgUrl
    ? `<img class="hmx-tt-thumb" src="${safe(imgUrl)}" alt="${safe(productName)}" loading="lazy" onerror="this.style.display='none'">`
    : `<div class="hmx-tt-thumb-placeholder">📦</div>`;

  const sizeBadge  = sizeName  ? `<span class="hmx-tt-badge badge-size">📐 ${safe(sizeName)}</span>`  : '';
  const colorBadge = colorName ? `<span class="hmx-tt-badge badge-color"><span class="hmx-tt-dot" style="${dotStyle}"></span> ${safe(colorName)}</span>` : '';
  const qtyBadge   = qty !== null && qty !== undefined ? `<span class="hmx-tt-badge badge-qty">✕ ${qty}</span>` : '';

  return `
    <div class="hmx-tt-item">
      <div class="hmx-tt-item-inner">
        ${thumbHTML}
        <div class="hmx-tt-info">
          <div class="hmx-tt-product-name" title="${safe(productName)}">${safe(productName)}</div>
          <div class="hmx-tt-meta">${sizeBadge}${colorBadge}${qtyBadge}</div>
        </div>
      </div>
    </div>`;
}

function renderLoading(tooltip: HTMLElement) {
  tooltip.innerHTML = `
    <div class="hmx-tt-loading">
      <div class="hmx-tt-spinner"></div>
      Loading product info…
    </div>`;
}

function renderResult(tooltip: HTMLElement, items: OrderItemRecord[]) {
  const itemsHTML = items.length > 0
    ? items.map(buildItemHTML).join('')
    : `<div style="color:rgba(148,163,184,.7);font-size:12px;text-align:center;padding:6px 0">No product details found.</div>`;

  tooltip.innerHTML = `
    <div class="hmx-tt-header">
      <div class="hmx-tt-icon">
        <svg width="14" height="14" fill="none" stroke="#fff" stroke-width="2.2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/>
        </svg>
      </div>
      <span class="hmx-tt-title">${items.length} Item${items.length !== 1 ? 's' : ''}</span>
    </div>
    <div class="hmx-tt-body">${itemsHTML}</div>`;
}

// ── Positioning ───────────────────────────────────────────────────────────────

function positionTooltip(tooltip: HTMLElement, anchor: HTMLElement) {
  const rect   = anchor.getBoundingClientRect();
  const margin = 8;
  const tw     = 300;

  let left = rect.left;
  let top  = rect.bottom + margin;

  if (left + tw > window.innerWidth  - margin) left = rect.right - tw;
  if (left < margin) left = margin;
  if (top + 300 > window.innerHeight - margin) {
    top = rect.top - 300 - margin;
    if (top < margin) top = margin;
  }
  tooltip.style.left = `${Math.round(left)}px`;
  tooltip.style.top  = `${Math.round(top)}px`;
}

function showTooltip(tooltip: HTMLElement) {
  tooltip.style.display = 'block';
  requestAnimationFrame(() => {
    tooltip.style.opacity   = '1';
    tooltip.style.transform = 'translateY(0) scale(1)';
  });
}

function hideTooltip(tooltip: HTMLElement) {
  tooltip.style.opacity   = '0';
  tooltip.style.transform = 'translateY(4px) scale(0.98)';
  setTimeout(() => { tooltip.style.display = 'none'; }, 150);
}

// ── ID extraction ─────────────────────────────────────────────────────────────

function extractItemIds(cell: HTMLElement): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();

  // Best: span.txt inside div.info-content (PocketBase relation cell structure)
  cell.querySelectorAll<HTMLElement>('div.info-content .txt').forEach(el => {
    const t = (el.textContent || '').trim();
    if (t && !seen.has(t)) { seen.add(t); ids.push(t); }
  });
  if (ids.length) return ids;

  // Fallback A: <a href="...&recordId=ID">
  cell.querySelectorAll<HTMLAnchorElement>('a[href*="recordId="]').forEach(a => {
    const m = (a.getAttribute('href') || '').match(/[?&]recordId=([^&]+)/);
    if (m && m[1] && !seen.has(m[1])) { seen.add(m[1]); ids.push(m[1]); }
  });
  if (ids.length) return ids;

  // Fallback B: any leaf element whose text is a 15-char PocketBase ID
  cell.querySelectorAll<HTMLElement>('span, div').forEach(el => {
    if (el.children.length > 0) return;
    const t = (el.textContent || '').trim();
    if (/^[a-z0-9]{15}$/i.test(t) && !seen.has(t)) { seen.add(t); ids.push(t); }
  });

  return ids;
}

// ── Cell attachment ───────────────────────────────────────────────────────────

let activeCell: HTMLElement | null = null;
let hideTimeout: number | null     = null;

function attachCellTooltip(cell: HTMLElement) {
  if (cell.getAttribute(ATTR_PROCESSED) === '1') return;
  cell.setAttribute(ATTR_PROCESSED, '1');

  cell.addEventListener('mouseenter', async () => {
    if (hideTimeout !== null) { clearTimeout(hideTimeout); hideTimeout = null; }

    const ids = extractItemIds(cell);
    if (ids.length === 0) return;

    const tooltip = getOrCreateTooltip();
    activeCell    = cell;

    positionTooltip(tooltip, cell);
    renderLoading(tooltip);
    showTooltip(tooltip);

    const items = await fetchOrderItems(ids);
    if (activeCell !== cell) return;

    renderResult(tooltip, items);
    positionTooltip(tooltip, cell);
  });

  cell.addEventListener('mousemove', () => {
    const t = document.getElementById(TOOLTIP_ID);
    if (t && t.style.display !== 'none') positionTooltip(t, cell);
  });

  cell.addEventListener('mouseleave', () => {
    activeCell = null;
    const t = document.getElementById(TOOLTIP_ID);
    if (t) {
      hideTimeout = window.setTimeout(() => { hideTooltip(t); hideTimeout = null; }, 80);
    }
  });
}

// ── Column detection ──────────────────────────────────────────────────────────

function findItemsColumnIndex(table: HTMLTableElement): number {
  const headers = Array.from(table.querySelectorAll('thead th'));
  for (let i = 0; i < headers.length; i++) {
    const th = headers[i];
    if (th.classList.contains('col-field-items')) return i;
    const text = (th.textContent || '').trim().toLowerCase();
    if (text === 'items' || text === 'item' || text === 'order_items') return i;
  }
  return -1;
}

// ── Main entry point ──────────────────────────────────────────────────────────

export function scanAndAttachTooltips(): void {
  document.querySelectorAll<HTMLTableElement>('table').forEach(table => {
    const colIdx = findItemsColumnIndex(table);
    if (colIdx === -1) return;

    table.querySelectorAll('tbody tr').forEach(row => {
      const cells = Array.from(row.querySelectorAll('td'));
      const cell  = cells[colIdx] as HTMLElement | undefined;
      if (cell) attachCellTooltip(cell);
    });
  });
}
