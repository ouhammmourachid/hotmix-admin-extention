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
  style.textContent = tooltipStyles;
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

  const imgUrl = resolveProductImageUrl(productObj);

  // Thumbnail
  const thumbHTML = imgUrl
    ? `<img
        src="${safe(imgUrl)}"
        alt="${safe(productName)}"
        loading="lazy"
        onerror="this.style.display='none'"
        class="hmx-w-14 hmx-h-14 hmx-rounded-lg hmx-object-cover hmx-shrink-0 hmx-border hmx-border-white/10 hmx-bg-white/5"
      >`
    : `<div class="hmx-w-14 hmx-h-14 hmx-rounded-lg hmx-shrink-0 hmx-flex hmx-items-center hmx-justify-center hmx-bg-white/5 hmx-border hmx-border-white/10 hmx-text-2xl">📦</div>`;

  // Color dot
  const dotBg = colorHex
    ? (colorHex.startsWith('#') ? colorHex : '#' + colorHex)
    : 'rgba(255,255,255,0.25)';

  const sizeBadge = sizeName
    ? `<span class="hmx-inline-flex hmx-items-center hmx-gap-1 hmx-px-2 hmx-py-0.5 hmx-rounded-full hmx-text-xs hmx-font-medium hmx-bg-blue-500/20 hmx-border hmx-border-blue-500/30 hmx-text-blue-300">📐 ${safe(sizeName)}</span>`
    : '';

  const colorBadge = colorName
    ? `<span class="hmx-inline-flex hmx-items-center hmx-gap-1.5 hmx-px-2 hmx-py-0.5 hmx-rounded-full hmx-text-xs hmx-font-medium hmx-bg-emerald-500/15 hmx-border hmx-border-emerald-500/25 hmx-text-emerald-300">
        <span class="hmx-w-4 hmx-h-4 hmx-rounded-full hmx-inline-block hmx-shrink-0 hmx-border hmx-border-white/30" style="background:${dotBg}"></span>
        ${safe(colorName)}
      </span>`
    : '';

  const qtyBadge = qty !== null && qty !== undefined
    ? `<span class="hmx-inline-flex hmx-items-center hmx-gap-1 hmx-px-2 hmx-py-0.5 hmx-rounded-full hmx-text-xs hmx-font-medium hmx-bg-amber-500/15 hmx-border hmx-border-amber-500/25 hmx-text-amber-300">✕ ${qty}</span>`
    : '';

  return `
    <div class="hmx-bg-white/[0.04] hmx-border hmx-border-white/[0.07] hmx-rounded-xl hmx-p-2.5">
      <div class="hmx-flex hmx-items-start hmx-gap-2.5">
        ${thumbHTML}
        <div class="hmx-flex-1 hmx-min-w-0">
          <div class="hmx-font-semibold hmx-text-sm hmx-text-slate-100 hmx-mb-1 hmx-truncate" title="${safe(productName)}">
            ${safe(productName)}
          </div>
          <div class="hmx-flex hmx-flex-wrap hmx-gap-1">
            ${sizeBadge}${colorBadge}${qtyBadge}
          </div>
        </div>
      </div>
    </div>`;
}

function renderLoading(tooltip: HTMLElement) {
  tooltip.innerHTML = `
    <div class="hmx-flex hmx-items-center hmx-gap-2 hmx-px-4 hmx-py-4 hmx-text-slate-400 hmx-text-xs">
      <div class="hmx-w-3.5 hmx-h-3.5 hmx-rounded-full hmx-border-2 hmx-border-violet-500/30 hmx-border-t-violet-500 hmx-animate-spin hmx-shrink-0"></div>
      Loading product info…
    </div>`;
}

function renderItems(tooltip: HTMLElement, items: OrderItemRecord[]) {
  const body = items.length > 0
    ? items.map(buildItemHTML).join('')
    : `<p class="hmx-text-center hmx-text-xs hmx-text-slate-500 hmx-py-2">No product details found.</p>`;

  tooltip.innerHTML = `
    <div class="hmx-flex hmx-items-center hmx-gap-2 hmx-px-3.5 hmx-py-2.5 hmx-border-b hmx-border-violet-500/20"
         style="background:linear-gradient(90deg,rgba(139,92,246,.22) 0%,rgba(59,130,246,.12) 100%)">
      <div class="hmx-w-7 hmx-h-7 hmx-rounded-lg hmx-flex hmx-items-center hmx-justify-center hmx-shrink-0"
           style="background:linear-gradient(135deg,#7c3aed,#3b82f6)">
        <svg width="13" height="13" fill="none" stroke="#fff" stroke-width="2.2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/>
        </svg>
      </div>
      <span class="hmx-text-[11px] hmx-font-semibold hmx-uppercase hmx-tracking-widest hmx-text-violet-400">
        ${items.length} Item${items.length !== 1 ? 's' : ''}
      </span>
    </div>
    <div class="hmx-flex hmx-flex-col hmx-gap-1.5 hmx-p-2.5 hmx-max-h-80 hmx-overflow-y-auto">
      ${body}
    </div>`;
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
      minWidth:     '240px',
      maxWidth:     '360px',
      borderRadius: '14px',
      overflow:     'hidden',
      transition:   'opacity 0.15s ease, transform 0.15s ease',
      opacity:      '0',
      transform:    'translateY(4px) scale(0.98)',
      pointerEvents:'none',
      background:   'linear-gradient(135deg,#1e1b2e 0%,#16213e 100%)',
      border:       '1px solid rgba(139,92,246,0.35)',
      boxShadow:    '0 20px 40px rgba(0,0,0,0.5)',
      fontFamily:   'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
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
