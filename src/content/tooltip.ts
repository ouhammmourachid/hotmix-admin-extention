// ─────────────────────────────────────────────────────────────────────────────
//  Order Items Tooltip  — styled with Tailwind (prefix: hmx-)
// ─────────────────────────────────────────────────────────────────────────────
import tooltipStyles from './tooltip.css?inline';

const TOOLTIP_ID     = 'hmx-items-tooltip';
const STYLES_ID      = 'hmx-tooltip-styles';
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

// ── Inject Tailwind CSS once ──────────────────────────────────────────────────

function ensureStyles() {
  if (document.getElementById(STYLES_ID)) return;
  const style = document.createElement('style');
  style.id = STYLES_ID;
  style.textContent = tooltipStyles + '\n@keyframes hmxSpin{to{transform:rotate(360deg)}}';
  document.head.appendChild(style);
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
          if (parsed && typeof parsed.token === 'string' && parsed.token.startsWith('ey')) {
            return parsed.token;
          }
        } catch { /* not JSON */ }
      }
    } catch { /* storage blocked */ }
  }
  return '';
}

// ── API Fetching ──────────────────────────────────────────────────────────────

const itemCache = new Map<string, OrderItemRecord>();

async function fetchOrderItemRaw(id: string): Promise<FetchResult> {
  const origin  = window.location.origin;
  const token   = findAuthToken();
  const url     = `${origin}/api/collections/order_items/records/${id}?expand=product,size,color`;
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = token;

  try {
    const res     = await fetch(url, { credentials: 'include', headers });
    const rawText = await res.text();
    if (!res.ok) return { ok: false, status: res.status, data: null, rawText };

    let data: OrderItemRecord;
    try { data = JSON.parse(rawText) as OrderItemRecord; }
    catch { return { ok: false, status: res.status, data: null, rawText, error: 'JSON parse failed' }; }

    if (data.expand && typeof data.expand === 'object') {
      const exp = data.expand as Record<string, unknown>;
      for (const key of Object.keys(exp)) {
        (data as Record<string, unknown>)[key] = exp[key];
      }
    }
    return { ok: true, status: res.status, data, rawText };
  } catch (err: unknown) {
    return { ok: false, status: 0, data: null, rawText: '', error: String(err) };
  }
}

async function fetchOrderItems(itemIds: string[]): Promise<OrderItemRecord[]> {
  const items: OrderItemRecord[] = [];
  for (const id of itemIds) {
    if (itemCache.has(id)) { items.push(itemCache.get(id)!); continue; }
    const result = await fetchOrderItemRaw(id);
    if (result.ok && result.data) { itemCache.set(id, result.data); items.push(result.data); }
  }
  return items;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function resolveStr(obj: Record<string, unknown> | undefined, ...keys: string[]): string {
  if (!obj) return '';
  for (const k of keys) {
    const v = obj[k];
    if (v && typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function safe(s: string) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function resolveProductImageUrl(productObj: Record<string, unknown> | undefined): string {
  if (!productObj) return '';
  const origin       = window.location.origin;
  const collectionId = resolveStr(productObj, 'collectionId', 'collectionName') || 'products';
  const recordId     = resolveStr(productObj, 'id');
  if (!recordId) return '';
  const imageFields  = ['images', 'image', 'photos', 'photo', 'thumbnail', 'thumbnails', 'cover', 'avatar', 'picture'];
  for (const field of imageFields) {
    const val = productObj[field];
    if (!val) continue;
    const filename = Array.isArray(val) ? (val[0] as string) : typeof val === 'string' ? val : '';
    if (filename) return `${origin}/api/files/${collectionId}/${recordId}/${filename}?thumb=100x100`;
  }
  return '';
}

// ── Rendering ─────────────────────────────────────────────────────────────────

function buildItemHTML(item: OrderItemRecord): string {
  const productObj = (item.product ?? item['expand_product']) as Record<string, unknown> | undefined;
  const sizeObj    = (item.size    ?? item['expand_size'])    as Record<string, unknown> | undefined;
  const colorObj   = (item.color   ?? item['expand_color'])   as Record<string, unknown> | undefined;

  const productName =
    resolveStr(productObj, 'name', 'title', 'label') ||
    resolveStr(item as Record<string, unknown>, 'product_name', 'productName') || '—';

  const sizeName =
    resolveStr(sizeObj, 'name', 'label', 'value') ||
    resolveStr(item as Record<string, unknown>, 'size_name', 'sizeName') || '';

  const colorName =
    resolveStr(colorObj, 'name', 'label') ||
    resolveStr(item as Record<string, unknown>, 'color_name', 'colorName') || '';

  const colorHex = resolveStr(colorObj, 'hex', 'value', 'code') || '';

  const qty =
    item.quantity  !== undefined ? item.quantity  :
    item['qty']    !== undefined ? item['qty']    :
    item['amount'] !== undefined ? item['amount'] : null;

  // ── Thumbnail (40 × 40, compact) ──────────────────────────────────────────
  const imgUrl    = resolveProductImageUrl(productObj);
  const thumbHTML = imgUrl
    ? `<img src="${safe(imgUrl)}" alt="${safe(productName)}" loading="lazy"
           onerror="this.style.display='none'"
           style="width:40px;height:40px;border-radius:6px;object-fit:cover;flex-shrink:0;border:1px solid rgba(255,255,255,0.08)">`
    : `<div style="width:40px;height:40px;border-radius:6px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:18px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.07)">📦</div>`;

  // ── Color dot ────────────────────────────────────────────────────────────────
  const dotBg = colorHex
    ? (colorHex.startsWith('#') ? colorHex : '#' + colorHex)
    : 'rgba(255,255,255,0.2)';

  // ── Chips — exact clone of PocketBase's .label style ─────────────────────────
  //   background: rgba(0,0,0,0.08) on light / rgba(255,255,255,0.08) on dark
  //   border: 1px solid rgba(255,255,255,0.1)
  //   border-radius: 4px, padding: 1px 6px, font-size: 11px
  const chip = (content: string) =>
    `<span style="display:inline-flex;align-items:center;gap:4px;padding:1px 6px;border-radius:4px;font-size:11px;line-height:1.6;white-space:nowrap;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.1);color:#cbd5e0">${content}</span>`;

  const sizeBadge  = sizeName  ? chip(safe(sizeName))  : '';
  const colorBadge = colorName
    ? chip(`<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${dotBg};border:1px solid rgba(255,255,255,0.25);flex-shrink:0"></span>${safe(colorName)}`)
    : '';
  const qtyBadge   = qty !== null && qty !== undefined
    ? chip(`×&thinsp;${qty}`)
    : '';

  return `
    <div style="display:flex;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,0.06)">
      ${thumbHTML}
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:500;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:4px" title="${safe(productName)}">${safe(productName)}</div>
        <div style="display:flex;flex-wrap:wrap;gap:4px">${sizeBadge}${colorBadge}${qtyBadge}</div>
      </div>
    </div>`;
}

function renderLoading(tooltip: HTMLElement) {
  tooltip.innerHTML =
    `<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;color:#718096;font-size:12px">
       <div style="width:12px;height:12px;border-radius:50%;border:2px solid rgba(255,255,255,0.1);border-top-color:rgba(255,255,255,0.45);animation:hmxSpin .7s linear infinite;flex-shrink:0"></div>
       Loading…
     </div>`;
}

function renderItems(tooltip: HTMLElement, items: OrderItemRecord[]) {
  const body = items.length > 0
    ? items.map(buildItemHTML).join('')
    : `<p style="text-align:center;font-size:12px;color:#718096;padding:10px">No product details found.</p>`;

  // Header: plain muted text, no icon box — matches PocketBase's own dropdown section labels
  tooltip.innerHTML =
    `<div style="padding:6px 12px 5px;border-bottom:1px solid rgba(255,255,255,0.07)">
       <span style="font-size:10px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#4a5568">
         Order items
       </span>
     </div>
     <div style="max-height:280px;overflow-y:auto">${body}</div>`;
}

// ── Tooltip DOM ───────────────────────────────────────────────────────────────

function getOrCreateTooltip(): HTMLElement {
  ensureStyles();
  let el = document.getElementById(TOOLTIP_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = TOOLTIP_ID;
    el.setAttribute('role', 'tooltip');
    // Base container styles — kept as inline since they control visibility/animation
    Object.assign(el.style, {
      position:     'fixed',
      zIndex:       '2147483647',
      display:      'none',
      minWidth:     '260px',
      maxWidth:     '360px',
      borderRadius: '8px',
      overflow:     'hidden',
      transition:   'opacity 0.12s ease, transform 0.12s ease',
      opacity:      '0',
      transform:    'translateY(4px) scale(0.98)',
      pointerEvents:'none',
      // Match PocketBase's dark card background
      background:   '#1c1f2d',
      border:       '1px solid rgba(255,255,255,0.1)',
      boxShadow:    '0 8px 24px rgba(0,0,0,0.4), 0 2px 6px rgba(0,0,0,0.3)',
      fontFamily:   'Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      fontSize:     '13px',
      color:        '#a0aec0',
    });
    document.body.appendChild(el);
  }
  return el;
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
  if (top + 320 > window.innerHeight - margin) {
    top = rect.top - 320 - margin;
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

  cell.querySelectorAll<HTMLElement>('div.info-content .txt').forEach(el => {
    const t = (el.textContent || '').trim();
    if (t && !seen.has(t)) { seen.add(t); ids.push(t); }
  });
  if (ids.length) return ids;

  cell.querySelectorAll<HTMLAnchorElement>('a[href*="recordId="]').forEach(a => {
    const m = (a.getAttribute('href') || '').match(/[?&]recordId=([^&]+)/);
    if (m && m[1] && !seen.has(m[1])) { seen.add(m[1]); ids.push(m[1]); }
  });
  if (ids.length) return ids;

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
    renderItems(tooltip, items);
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
