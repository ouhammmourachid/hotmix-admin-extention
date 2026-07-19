// ─────────────────────────────────────────────────────────────────────────────
//  Color Swatch Enhancer
//  Adds a colored square next to every color record label in PocketBase tables
//  and list items, and shows a detail modal on click.
// ─────────────────────────────────────────────────────────────────────────────

// ── Helpers ───────────────────────────────────────────────────────────────────

function isHexColor(value: string): boolean {
  return /^#([0-9A-F]{3}){1,2}$/i.test(value);
}

/** Auth token — same approach as tooltip.ts */
function getAuthToken(): string {
  const stores: Storage[] = [localStorage, sessionStorage];
  for (const store of stores) {
    try {
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (!key) continue;
        const raw = store.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (parsed && typeof parsed.token === 'string' && parsed.token.startsWith('ey')) {
            return parsed.token;
          }
        } catch { /* not JSON */ }
      }
    } catch { /* storage blocked */ }
  }
  return '';
}

// ── Color record cache ────────────────────────────────────────────────────────

const colorCache = new Map<string, string | null>(); // colorId → hex or null

async function fetchColorHex(colorId: string): Promise<string | null> {
  if (colorCache.has(colorId)) return colorCache.get(colorId)!;

  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = token;

  try {
    const res  = await fetch(`/api/collections/colors/records/${colorId}`, { credentials: 'include', headers });
    if (!res.ok) { colorCache.set(colorId, null); return null; }
    const data = await res.json() as Record<string, unknown>;
    // Try common field names for the hex code
    const hex  = (['code', 'hex', 'color', 'value'] as const)
      .map(k => data[k])
      .find(v => typeof v === 'string' && isHexColor(v as string)) as string | undefined;
    const result = hex ?? null;
    colorCache.set(colorId, result);
    return result;
  } catch {
    colorCache.set(colorId, null);
    return null;
  }
}

// ── Swatch injection ──────────────────────────────────────────────────────────

function injectSwatch(
  textElement: Element,
  hexCode: string,
  colorName: string,
  size: number,
): void {
  // Avoid double-injection
  if (textElement.querySelector('[data-hmx-swatch]')) return;

  const originalText = textElement.textContent ?? '';
  textElement.textContent = '';

  const wrapper = document.createElement('div');
  wrapper.setAttribute('data-hmx-swatch', '1');
  wrapper.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer';
  wrapper.title = `${hexCode} — click for details`;

  const swatch = document.createElement('div');
  swatch.style.cssText = [
    `width:${size}px`,
    `height:${size}px`,
    'border-radius:3px',
    'border:1px solid rgba(0,0,0,0.18)',
    `background-color:${hexCode}`,
    'flex-shrink:0',
    'box-shadow:0 1px 2px rgba(0,0,0,0.12)',
  ].join(';');

  const nameSpan = document.createElement('span');
  nameSpan.textContent = originalText;

  wrapper.appendChild(swatch);
  wrapper.appendChild(nameSpan);
  textElement.appendChild(wrapper);

  wrapper.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    showColorModal(hexCode, colorName);
  });
}

// ── Table column enhancement (generic) ───────────────────────────────────────

/**
 * Scan every cell in a given column class (e.g. '.col-field-colors',
 * '.col-field-color') and inject a colour swatch into each relation label.
 */
function enhanceColorColumn(columnSelector: string, swatchSize = 16): void {
  document.querySelectorAll<HTMLElement>(columnSelector).forEach(cell => {
    cell.querySelectorAll<HTMLElement>('.label').forEach(label => {
      if (label.dataset.hmxColorEnhanced) return;

      const textEl = label.querySelector('.record-info-excerpt .info-content .txt');
      if (!textEl) return;

      const colorName = textEl.textContent?.trim() ?? '';
      const recordLink = label.querySelector<HTMLAnchorElement>('a[href*="recordId="]');
      if (!recordLink) return;

      const colorId = (recordLink.getAttribute('href') ?? '').split('recordId=')[1];
      if (!colorId) return;

      label.dataset.hmxColorEnhanced = '1';

      fetchColorHex(colorId).then(hex => {
        if (hex) injectSwatch(textEl, hex, colorName, swatchSize);
      });
    });
  });
}

function enhanceTableColors(): void {
  // Colors collection table  (.col-field-colors)
  enhanceColorColumn('.col-field-colors', 16);
  // order_items table  (.col-field-color  — singular)
  enhanceColorColumn('.col-field-color', 16);
}

// ── List item enhancement ─────────────────────────────────────────────────────

function enhanceListItemColors(): void {
  document.querySelectorAll<HTMLElement>('.list-item').forEach(listItem => {
    if (listItem.dataset.hmxColorEnhanced) return;

    const textEl   = listItem.querySelector('.record-info-excerpt .info-content .txt');
    if (!textEl) return;

    const colorName  = textEl.textContent?.trim() ?? '';
    const recordLink = listItem.querySelector<HTMLAnchorElement>('a.record-link[href*="recordId="]');
    if (!recordLink) return;

    const href = recordLink.getAttribute('href') ?? '';
    if (!href.includes('collection=pbc_4121804497')) return;

    const colorId = href.split('recordId=')[1];
    if (!colorId) return;

    listItem.dataset.hmxColorEnhanced = '1';

    fetchColorHex(colorId).then(hex => {
      if (hex) injectSwatch(textEl, hex, colorName, 18);
    });
  });
}

// ── Color detail modal ────────────────────────────────────────────────────────

const MODAL_ID    = 'hmx-color-modal';
const BACKDROP_ID = 'hmx-color-backdrop';

function getOrCreateModal(): { modal: HTMLElement; backdrop: HTMLElement } {
  let backdrop = document.getElementById(BACKDROP_ID) as HTMLElement | null;
  let modal    = document.getElementById(MODAL_ID)    as HTMLElement | null;

  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = BACKDROP_ID;
    backdrop.style.cssText =
      'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:9999;display:none';
    document.body.appendChild(backdrop);
    backdrop.addEventListener('click', closeModal);
  }

  if (!modal) {
    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.style.cssText = [
      'position:fixed',
      'top:50%',
      'left:50%',
      'transform:translate(-50%,-50%)',
      'background:#1c1f2d',
      'border:1px solid rgba(255,255,255,0.1)',
      'border-radius:10px',
      'box-shadow:0 8px 24px rgba(0,0,0,0.5)',
      'z-index:10000',
      'display:none',
      'min-width:280px',
      'padding:20px',
      'font-family:Inter,-apple-system,"Segoe UI",Roboto,sans-serif',
      'color:#e2e8f0',
    ].join(';');
    document.body.appendChild(modal);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
  }

  return { modal, backdrop };
}

function closeModal(): void {
  const modal    = document.getElementById(MODAL_ID);
  const backdrop = document.getElementById(BACKDROP_ID);
  if (modal)    modal.style.display    = 'none';
  if (backdrop) backdrop.style.display = 'none';
}

function showColorModal(hexCode: string, colorName: string): void {
  const { modal, backdrop } = getOrCreateModal();

  modal.innerHTML = `
    <div style="margin-bottom:16px;text-align:center">
      <div style="font-size:16px;font-weight:600;color:#e2e8f0;margin-bottom:12px">${colorName}</div>

      <div style="
        width:100%;height:100px;border-radius:8px;
        background-color:${hexCode};
        border:1px solid rgba(255,255,255,0.12);
        margin-bottom:12px;
        position:relative;overflow:hidden;
      ">
        <span style="
          position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
          font-family:monospace;font-size:13px;
          background:rgba(0,0,0,0.35);
          color:#fff;letter-spacing:0.05em
        ">${hexCode}</span>
      </div>

      <div style="
        padding:10px 14px;border-radius:6px;
        background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.09);
        font-family:monospace;font-size:18px;font-weight:700;
        color:#e2e8f0;letter-spacing:0.06em;text-align:center;
      ">${hexCode}</div>
    </div>

    <div style="display:flex;gap:8px;justify-content:center">
      <button id="hmx-copy-btn" style="
        padding:8px 18px;border-radius:6px;border:none;cursor:pointer;
        font-size:13px;font-weight:500;
        background:rgba(99,102,241,0.8);color:#fff;
      ">📋 Copy</button>
      <button id="hmx-close-btn" style="
        padding:8px 18px;border-radius:6px;border:1px solid rgba(255,255,255,0.1);cursor:pointer;
        font-size:13px;font-weight:500;
        background:rgba(255,255,255,0.06);color:#a0aec0;
      ">Close</button>
    </div>
  `;

  modal.style.display    = 'block';
  backdrop.style.display = 'block';

  const copyBtn  = document.getElementById('hmx-copy-btn')!;
  const closeBtn = document.getElementById('hmx-close-btn')!;

  copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(hexCode).catch(() => {});
    copyBtn.textContent = '✓ Copied!';
    (copyBtn as HTMLButtonElement).style.background = 'rgba(16,185,129,0.8)';
    setTimeout(() => {
      copyBtn.innerHTML = '📋 Copy';
      (copyBtn as HTMLButtonElement).style.background = 'rgba(99,102,241,0.8)';
    }, 1500);
  });

  closeBtn.addEventListener('click', closeModal);
}

// ── Main entry point ──────────────────────────────────────────────────────────

export function enhanceColors(): void {
  enhanceTableColors();
  enhanceListItemColors();
}
