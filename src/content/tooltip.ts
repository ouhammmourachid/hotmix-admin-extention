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

export async function fetchOrderItems(itemIds: string[]): Promise<OrderItemRecord[]> {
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

  // Header: uppercase section title matching Image 2
  tooltip.innerHTML =
    `<div style="padding:6px 12px 5px;border-bottom:1px solid rgba(255,255,255,0.07)">
       <span style="font-size:10px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#718096">
         ORDER ITEMS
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
    Object.assign(el.style, {
      position:     'fixed',
      zIndex:       '2147483647',
      display:      'none',
      minWidth:     '260px',
      maxWidth:     '340px',
      borderRadius: '8px',
      overflow:     'hidden',
      transition:   'opacity 0.12s ease, transform 0.12s ease',
      opacity:      '0',
      transform:    'translateY(4px) scale(0.98)',
      pointerEvents:'none',
      background:   '#1b1e2e',
      border:       '1px solid rgba(255,255,255,0.12)',
      boxShadow:    '0 8px 24px rgba(0,0,0,0.45), 0 2px 6px rgba(0,0,0,0.3)',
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
  const tw     = 320;
  const th     = tooltip.offsetHeight || 280;

  let left = rect.left;
  let top  = rect.bottom + margin;

  if (left + tw > window.innerWidth - margin) {
    left = rect.right - tw;
  }
  if (left + tw > window.innerWidth - margin) {
    left = window.innerWidth - tw - margin;
  }
  if (left < margin) left = margin;

  if (top + th > window.innerHeight - margin) {
    top = rect.top - th - margin;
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

export function extractItemIds(container: HTMLElement): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();

  const addId = (id: string) => {
    const clean = id.trim();
    if (clean && /^[a-z0-9]{15}$/i.test(clean) && !seen.has(clean)) {
      seen.add(clean);
      ids.push(clean);
    }
  };

  // 1. Check data attributes
  container.querySelectorAll<HTMLElement>('[data-record-id], [data-id]').forEach(el => {
    const id = el.getAttribute('data-record-id') || el.getAttribute('data-id');
    if (id) addId(id);
  });
  if (container.hasAttribute('data-record-id')) addId(container.getAttribute('data-record-id')!);
  if (container.hasAttribute('data-id')) addId(container.getAttribute('data-id')!);

  // 2. Check info-content .txt (table cell)
  container.querySelectorAll<HTMLElement>('div.info-content .txt').forEach(el => {
    addId(el.textContent || '');
  });

  // 3. Check anchor links
  container.querySelectorAll<HTMLAnchorElement>('a[href]').forEach(a => {
    const href = a.getAttribute('href') || '';
    const m = href.match(/[?&]recordId=([^&]+)/) || href.match(/\/records\/[^/]+\/([a-z0-9]{15})/i);
    if (m && m[1]) addId(m[1]);
  });

  // 4. Check leaf elements
  container.querySelectorAll<HTMLElement>('span, div, a, button, code, label, p').forEach(el => {
    if (el.children.length === 0) {
      const t = (el.textContent || '').trim();
      if (/^[a-z0-9]{15}$/i.test(t)) addId(t);
    }
  });

  // 5. Fallback regex match across whole innerText / textContent
  if (ids.length === 0) {
    const text = container.innerText || container.textContent || '';
    const matches = text.match(/\b[a-z0-9]{15}\b/gi);
    if (matches) {
      matches.forEach(addId);
    }
  }

  return ids;
}

// ── Element attachment ────────────────────────────────────────────────────────

let activeAnchor: HTMLElement | null = null;
let hideTimeout: number | null       = null;

function attachTooltipToElement(element: HTMLElement, getIdsContainer?: () => HTMLElement) {
  if (element.getAttribute(ATTR_PROCESSED) === '1') return;
  element.setAttribute(ATTR_PROCESSED, '1');

  element.addEventListener('mouseenter', async () => {
    if (hideTimeout !== null) { clearTimeout(hideTimeout); hideTimeout = null; }

    const searchTarget = getIdsContainer ? getIdsContainer() : element;
    const ids = extractItemIds(searchTarget);
    if (ids.length === 0) return;

    const tooltip = getOrCreateTooltip();
    activeAnchor  = element;
    positionTooltip(tooltip, element);
    renderLoading(tooltip);
    showTooltip(tooltip);

    const items = await fetchOrderItems(ids);
    if (activeAnchor !== element) return;
    renderItems(tooltip, items);
    positionTooltip(tooltip, element);
  });

  element.addEventListener('mousemove', () => {
    const t = document.getElementById(TOOLTIP_ID);
    if (t && t.style.display !== 'none' && activeAnchor === element) {
      positionTooltip(t, element);
    }
  });

  element.addEventListener('mouseleave', () => {
    activeAnchor = null;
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

// ── Drawer / Panel scanning ───────────────────────────────────────────────────

function scanDrawerFields(): void {
  const fieldSelectors = [
    '.field-key-items',
    '.field-items',
    '[data-field="items"]',
    '[data-key="items"]',
    '.field[data-key="items"]',
    '.field',
    '.form-field'
  ];

  const candidateFields = document.querySelectorAll<HTMLElement>(fieldSelectors.join(','));

  candidateFields.forEach(field => {
    let isItemsField = false;

    if (
      field.classList.contains('field-key-items') ||
      field.classList.contains('field-items') ||
      field.getAttribute('data-field') === 'items' ||
      field.getAttribute('data-key') === 'items'
    ) {
      isItemsField = true;
    } else {
      const label = field.querySelector('.label, label, .field-label, .title, .header, span.txt, .label-text');
      if (label) {
        const text = (label.textContent || '').trim().toLowerCase();
        const cleanText = text.replace(/^[<#T📅\s]+/, '').trim();
        if (cleanText === 'items' || cleanText === 'item' || cleanText === 'order_items' || cleanText === 'order items') {
          isItemsField = true;
        }
      }
    }

    if (!isItemsField) return;

    // Attach to the field content box / container
    const contentContainer = field.querySelector<HTMLElement>('.field-content, .list, .selected-records, .relation-list') || field;
    attachTooltipToElement(contentContainer, () => field);

    // Attach to individual item elements / chips / rows
    const itemSelectors = [
      '.label-item',
      '.chip',
      '.pill',
      '.item',
      '.selected-item',
      '.list-item',
      '.relation-item',
      '.btn-chip',
      '.label',
      'a[href*="recordId="]',
      'div',
      'span'
    ];

    const childItems = contentContainer.querySelectorAll<HTMLElement>(itemSelectors.join(','));
    childItems.forEach(child => {
      const text = (child.textContent || '').trim();
      const hasRecordId = /^[a-z0-9]{15}$/i.test(text) ||
                          child.querySelector('a[href*="recordId="]') !== null ||
                          (child.tagName === 'A' && (child.getAttribute('href') || '').includes('recordId=')) ||
                          /\b[a-z0-9]{15}\b/i.test(text);

      if (hasRecordId && child !== contentContainer && child.children.length < 5) {
        attachTooltipToElement(child, () => field);
      }
    });
  });
}

// ── Main entry point ──────────────────────────────────────────────────────────

export function scanAndAttachTooltips(): void {
  // 1. Table rows in main list view
  document.querySelectorAll<HTMLTableElement>('table').forEach(table => {
    const colIdx = findItemsColumnIndex(table);
    if (colIdx === -1) return;
    table.querySelectorAll('tbody tr').forEach(row => {
      const cells = Array.from(row.querySelectorAll('td'));
      const cell  = cells[colIdx] as HTMLElement | undefined;
      if (cell) attachTooltipToElement(cell);
    });
  });

  // 2. Edit record drawer / panel fields
  scanDrawerFields();
}

