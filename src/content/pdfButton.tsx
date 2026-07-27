import { useState, useEffect, useCallback } from 'react';
import { jsPDF } from 'jspdf';

export interface InventorySalesRow {
  id: string;
  product: string;
  colorName: string;
  colorHex?: string;
  sizeName: string;
  totalOrders: number;
  productId?: string;
  colorId?: string;
  imageUrl?: string;
  imageBase64?: string;
  rowElement?: HTMLTableRowElement;
}

interface GeneratePdfButtonProps {
  collectionName?: string;
}

/** Helper to extract clean text from table cells, stripping external link icons */
function cleanText(rawText: string): string {
  if (!rawText) return '';
  return rawText
    .replace(/\s+/g, ' ')
    .replace(/[↗↵\u2190-\u21FF]/g, '')
    .trim();
}

/** Try a list of possible column names to pick cell value */
function pickCellText(rawFields: Record<string, string>, ...aliases: string[]): string {
  for (const alias of aliases) {
    const lower = alias.toLowerCase();
    for (const key of Object.keys(rawFields)) {
      if (key.toLowerCase() === lower) {
        return cleanText(rawFields[key]);
      }
    }
  }
  return '';
}

/** Auth token discovery from localStorage / sessionStorage */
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

/** Predefined dictionary of French & English color names to HEX codes */
const NAMED_COLORS: Record<string, string> = {
  'rose': '#f472b6',
  'pink': '#f472b6',
  'jaune': '#eab308',
  'jeune': '#eab308', // Handle common typo from data (Jeune -> Jaune)
  'yellow': '#eab308',
  'rouge': '#ef4444',
  'red': '#ef4444',
  'noir': '#18181b',
  'black': '#18181b',
  'blanc': '#ffffff',
  'white': '#ffffff',
  'bleu': '#3b82f6',
  'blue': '#3b82f6',
  'vert': '#22c55e',
  'green': '#22c55e',
  'vert clair': '#86efac',
  'bleu ciel': '#7dd3fc',
  'gris': '#9ca3af',
  'grey': '#9ca3af',
  'gray': '#9ca3af',
  'violet': '#a855f7',
  'purple': '#a855f7',
  'orange': '#f97316',
  'beige': '#f5f5dc',
  'marron': '#78350f',
  'brown': '#78350f',
  'bordeaux': '#881337',
  'marine': '#1e3a8a',
  'navy': '#1e3a8a',
  'khaki': '#808000',
  'saumon': '#fa8072',
  'salmon': '#fa8072',
  'moustarde': '#eab308',
  'mustard': '#eab308',
  'lilas': '#c084fc',
  'lilac': '#c084fc',
  'turquoise': '#06b6d4',
  'cyan': '#06b6d4',
  'gold': '#d97706',
  'argent': '#cbd5e1',
  'silver': '#cbd5e1'
};

const colorHexCache = new Map<string, string | null>();

/** Convert HEX color string to RGB tuple [r, g, b] */
function hexToRgb(hex: string): [number, number, number] | null {
  let clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    clean = clean.split('').map(c => c + c).join('');
  }
  if (clean.length !== 6) return null;
  const num = parseInt(clean, 16);
  if (isNaN(num)) return null;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/** Fetch color record hex code from PocketBase API or dictionary */
async function fetchColorHexFromApi(colorIdOrName: string): Promise<string | null> {
  const norm = colorIdOrName.trim().toLowerCase();
  if (!norm || norm === 'n/a' || norm === '-') return null;

  if (colorHexCache.has(norm)) return colorHexCache.get(norm)!;

  // 1. Direct hex string check
  if (/^#?([0-9a-f]{3}){1,2}$/i.test(norm)) {
    const hex = norm.startsWith('#') ? norm : '#' + norm;
    colorHexCache.set(norm, hex);
    return hex;
  }

  // 2. Predefined color dictionary check
  if (NAMED_COLORS[norm]) {
    const hex = NAMED_COLORS[norm];
    colorHexCache.set(norm, hex);
    return hex;
  }

  // 3. Try fetching PocketBase API `/api/collections/colors/records/${colorIdOrName}`
  const origin = window.location.origin;
  const token = findAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = token;

  try {
    const res = await fetch(`${origin}/api/collections/colors/records/${colorIdOrName}`, { credentials: 'include', headers });
    if (res.ok) {
      const data = await res.json();
      const code = String(data.code || data.hex || data.color || data.value || '');
      if (/^#?([0-9a-f]{3}){1,2}$/i.test(code)) {
        const hex = code.startsWith('#') ? code : '#' + code;
        colorHexCache.set(norm, hex);
        return hex;
      }
    }
  } catch { /* ignore */ }

  // 4. Search PocketBase colors collection by name filter
  try {
    const res = await fetch(`${origin}/api/collections/colors/records?filter=(name='${encodeURIComponent(colorIdOrName)}')`, { credentials: 'include', headers });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.items) && data.items.length > 0) {
        const item = data.items[0];
        const code = String(item.code || item.hex || item.color || item.value || '');
        if (/^#?([0-9a-f]{3}){1,2}$/i.test(code)) {
          const hex = code.startsWith('#') ? code : '#' + code;
          colorHexCache.set(norm, hex);
          return hex;
        }
      }
    }
  } catch { /* ignore */ }

  colorHexCache.set(norm, null);
  return null;
}

/** Convert image URL into a guaranteed JPEG base64 string via HTML Canvas */
async function loadBase64ImageViaCanvas(url: string): Promise<string | null> {
  if (!url) return null;

  return new Promise((resolve) => {
    const token = findAuthToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = token;

    fetch(url, { credentials: 'include', headers })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        const objectUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width || 100;
            canvas.height = img.naturalHeight || img.height || 100;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0);
              const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
              URL.revokeObjectURL(objectUrl);
              resolve(dataUrl);
              return;
            }
          } catch (e) {
            console.warn('[HotMix] Canvas draw error:', e);
          }
          URL.revokeObjectURL(objectUrl);
          resolve(null);
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
        };
        img.src = objectUrl;
      })
      .catch((err) => {
        console.warn('[HotMix] Image fetch error for URL:', url, err);
        resolve(null);
      });
  });
}

/** Extract Product ID from row elements / links */
function extractProductIdFromRow(rowEl: HTMLTableRowElement): string {
  const anchors = Array.from(rowEl.querySelectorAll<HTMLAnchorElement>('a[href]'));
  for (const a of anchors) {
    const href = a.getAttribute('href') || '';
    const match = href.match(/recordId=([a-z0-9]{15})/i) ||
                  href.match(/\/records\/([a-z0-9]{15})/i) ||
                  href.match(/\/products\/records\/([a-z0-9]{15})/i);
    if (match && match[1]) {
      return match[1];
    }
  }

  const dataEls = Array.from(rowEl.querySelectorAll<HTMLElement>('[data-record-id], [data-id]'));
  for (const el of dataEls) {
    const id = el.getAttribute('data-record-id') || el.getAttribute('data-id');
    if (id && /^[a-z0-9]{15}$/i.test(id)) {
      return id;
    }
  }

  return '';
}

/** Extract Color ID from row elements / links */
function extractColorIdFromRow(rowEl: HTMLTableRowElement): string {
  const anchors = Array.from(rowEl.querySelectorAll<HTMLAnchorElement>('a[href]'));
  for (const a of anchors) {
    const href = a.getAttribute('href') || '';
    if (href.includes('colors') || href.includes('color')) {
      const match = href.match(/recordId=([a-z0-9]{15})/i) || href.match(/\/records\/([a-z0-9]{15})/i);
      if (match && match[1]) return match[1];
    }
  }
  return '';
}

/** Try to extract image filename from product API record */
function getFilenameFromProductRecord(productObj: Record<string, unknown>): { filename: string; collectionId: string; recordId: string } | null {
  const collectionId = String(productObj.collectionId || productObj.collectionName || 'products');
  const recordId = String(productObj.id || '');
  const imageFields = ['images', 'image', 'photos', 'photo', 'thumbnail', 'thumbnails', 'cover', 'avatar', 'picture', 'file', 'files'];

  for (const field of imageFields) {
    const val = productObj[field];
    if (!val) continue;
    const filename = Array.isArray(val) ? (val[0] as string) : typeof val === 'string' ? val : '';
    if (filename && recordId) {
      return { filename, collectionId, recordId };
    }
  }
  return null;
}

/** Fetch image URL for a given row */
async function fetchProductImageUrl(row: InventorySalesRow): Promise<string> {
  const origin = window.location.origin;
  const token = findAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = token;

  // 1. Check if an <img> tag is present inside table row HTML
  if (row.rowElement) {
    const imgEl = row.rowElement.querySelector<HTMLImageElement>('img');
    if (imgEl && imgEl.src && !imgEl.src.includes('data:image/svg+xml')) {
      return imgEl.src;
    }
  }

  // 2. Try fetching inventory_sales record expand=product
  if (row.id && /^[a-z0-9]{15}$/i.test(row.id)) {
    try {
      const res = await fetch(`${origin}/api/collections/inventory_sales/records/${row.id}?expand=product`, {
        credentials: 'include',
        headers,
      });
      if (res.ok) {
        const data = await res.json();
        const productObj = (data.product ?? data.expand?.product) as Record<string, unknown> | undefined;
        if (productObj) {
          const imgInfo = getFilenameFromProductRecord(productObj);
          if (imgInfo) {
            return `${origin}/api/files/${imgInfo.collectionId}/${imgInfo.recordId}/${imgInfo.filename}?thumb=100x100`;
          }
        }
      }
    } catch { /* ignore */ }
  }

  // 3. Try fetching product record directly if productId was found
  const productId = row.productId || (row.rowElement ? extractProductIdFromRow(row.rowElement) : '');
  if (productId) {
    try {
      const res = await fetch(`${origin}/api/collections/products/records/${productId}`, {
        credentials: 'include',
        headers,
      });
      if (res.ok) {
        const productObj = await res.json();
        const imgInfo = getFilenameFromProductRecord(productObj);
        if (imgInfo) {
          return `${origin}/api/files/${imgInfo.collectionId}/${imgInfo.recordId}/${imgInfo.filename}?thumb=100x100`;
        }
      }
    } catch { /* ignore */ }
  }

  return '';
}

/** Extract inventory_sales row data from active PocketBase table */
export function getInventorySalesData(): { rows: InventorySalesRow[]; isFiltered: boolean } {
  const allRows = Array.from(document.querySelectorAll<HTMLTableRowElement>('table tbody tr'));
  const checkedBoxes = Array.from(
    document.querySelectorAll<HTMLInputElement>('table tbody tr input[type="checkbox"]:checked')
  );

  const targetRows = checkedBoxes.length > 0
    ? checkedBoxes.map(cb => cb.closest('tr')).filter((tr): tr is HTMLTableRowElement => tr !== null)
    : allRows;

  const isFiltered = checkedBoxes.length > 0;
  const items: InventorySalesRow[] = [];

  for (let idx = 0; idx < targetRows.length; idx++) {
    const row = targetRows[idx];
    const cells = Array.from(row.querySelectorAll('td'));
    const table = row.closest('table');
    const headers = table
      ? Array.from(table.querySelectorAll('thead th')).map(th => (th.textContent || '').trim())
      : [];

    const rawFields: Record<string, string> = {};

    cells.forEach((cell, cellIdx) => {
      const header = headers[cellIdx] || `col_${cellIdx}`;
      rawFields[header] = cell.textContent || '';
    });

    const id =
      row.getAttribute('data-id') ||
      row.getAttribute('data-record-id') ||
      pickCellText(rawFields, 'id', 'ID') ||
      `REC_${idx + 1}`;

    const product = pickCellText(rawFields, 'product', 'produit', 'product_name', 'name', 'item');
    const colorName = pickCellText(rawFields, 'color_name', 'color', 'couleur', 'color_id');
    const sizeName = pickCellText(rawFields, 'size_name', 'size', 'taille', 'size_id');

    const rawTotalOrders = pickCellText(rawFields, 'total_orders', 'total', 'orders', 'sales', 'quantity', 'count');
    const parsedOrders = parseInt(rawTotalOrders.replace(/[^0-9]/g, ''), 10);
    const totalOrders = isNaN(parsedOrders) ? 0 : parsedOrders;

    const productId = extractProductIdFromRow(row);
    const colorId = extractColorIdFromRow(row);

    if (product || id) {
      items.push({
        id,
        product: product || 'Unknown Product',
        colorName: colorName || 'N/A',
        sizeName: sizeName || 'N/A',
        totalOrders,
        productId,
        colorId,
        rowElement: row,
      });
    }
  }

  return { rows: items, isFiltered };
}

export function countSelectedInventorySalesRows(): number {
  return document.querySelectorAll<HTMLInputElement>(
    'table tbody tr input[type="checkbox"]:checked'
  ).length;
}

/** Generate a clean PDF report using jsPDF */
export async function generateInventorySalesPDF(data: InventorySalesRow[]) {
  // Resolve product images & color HEX codes in parallel
  await Promise.all(
    data.map(async (row) => {
      try {
        const imgUrl = await fetchProductImageUrl(row);
        if (imgUrl) {
          row.imageUrl = imgUrl;
          row.imageBase64 = (await loadBase64ImageViaCanvas(imgUrl)) || undefined;
        }
      } catch { /* ignore */ }

      try {
        const targetColorQuery = row.colorId || row.colorName;
        if (targetColorQuery && targetColorQuery.toLowerCase() !== 'n/a') {
          row.colorHex = (await fetchColorHexFromApi(targetColorQuery)) || undefined;
        }
      } catch { /* ignore */ }
    })
  );

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  let currentY = margin;

  // Colors
  const primaryColor: [number, number, number] = [30, 41, 59]; // Slate 800
  const accentColor: [number, number, number] = [225, 29, 72]; // Rose/Red 600
  const tableHeaderBg: [number, number, number] = [241, 245, 249]; // Slate 100
  const borderLineColor: [number, number, number] = [226, 232, 240]; // Slate 200

  // 1. Header Banner
  doc.setFillColor(...accentColor);
  doc.rect(margin, currentY, 4, 18, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...primaryColor);
  doc.text('HOTMIX — Inventory Sales Report', margin + 8, currentY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
    ' ' + now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  doc.text(`Generated on: ${dateStr}  |  Collection: inventory_sales`, margin + 8, currentY + 14);

  currentY += 24;

  // 2. Summary KPI Cards
  const totalItemsCount = data.length;
  const totalSalesSum = data.reduce((sum, r) => sum + r.totalOrders, 0);

  const cardWidth = (pageWidth - (margin * 2) - 8) / 2;
  const cardHeight = 18;

  // Card 1: Total Products / Variants
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...borderLineColor);
  doc.roundedRect(margin, currentY, cardWidth, cardHeight, 2, 2, 'FD');

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL PRODUCTS / VARIANTS', margin + 6, currentY + 6);

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...primaryColor);
  doc.text(String(totalItemsCount), margin + 6, currentY + 14);

  // Card 2: Total Orders / Sales Volume
  const card2X = margin + cardWidth + 8;
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(card2X, currentY, cardWidth, cardHeight, 2, 2, 'FD');

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL ORDERS SOLD', card2X + 6, currentY + 6);

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...accentColor);
  doc.text(String(totalSalesSum), card2X + 6, currentY + 14);

  currentY += cardHeight + 10;

  // 3. Table Headers & Setup
  const colWidths = {
    index: 10,
    image: 24,
    product: 78,
    color: 25,
    size: 20,
    orders: 25,
  };

  const startX = margin;
  const tableWidth = pageWidth - (margin * 2); // 182mm

  const drawTableHeader = (yPos: number) => {
    doc.setFillColor(...tableHeaderBg);
    doc.rect(startX, yPos, tableWidth, 8, 'F');
    doc.setDrawColor(...borderLineColor);
    doc.line(startX, yPos + 8, startX + tableWidth, yPos + 8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);

    let x = startX + 2;
    doc.text('#', x, yPos + 5.5);

    x += colWidths.index;
    doc.text('IMAGE', x + 2, yPos + 5.5);

    x += colWidths.image;
    doc.text('PRODUCT NAME', x, yPos + 5.5);

    x += colWidths.product;
    doc.text('COLOR', x, yPos + 5.5);

    x += colWidths.color;
    doc.text('SIZE', x, yPos + 5.5);

    x += colWidths.size;
    doc.text('ORDERS', x + colWidths.orders - 2, yPos + 5.5, { align: 'right' });
  };

  drawTableHeader(currentY);
  currentY += 8;

  // 4. Render Table Rows with Product Images & Color Swatches
  const rowHeight = 15;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  data.forEach((row, idx) => {
    // Check if new page is needed
    if (currentY + rowHeight > pageHeight - 16) {
      doc.addPage();
      currentY = margin;
      drawTableHeader(currentY);
      currentY += 8;
    }

    // Alternating row background
    if (idx % 2 === 1) {
      doc.setFillColor(250, 250, 250);
      doc.rect(startX, currentY, tableWidth, rowHeight, 'F');
    }

    // Bottom border line
    doc.setDrawColor(241, 245, 249);
    doc.line(startX, currentY + rowHeight, startX + tableWidth, currentY + rowHeight);

    let x = startX + 2;

    // Index
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(148, 163, 184);
    doc.text(String(idx + 1), x, currentY + 9);

    // Product Image Thumbnail
    x += colWidths.index;
    const imgDim = 11;
    const imgX = x + 2;
    const imgY = currentY + 2;

    if (row.imageBase64) {
      try {
        doc.addImage(row.imageBase64, 'JPEG', imgX, imgY, imgDim, imgDim);
        doc.setDrawColor(226, 232, 240);
        doc.rect(imgX, imgY, imgDim, imgDim, 'S');
      } catch {
        doc.setFillColor(241, 245, 249);
        doc.rect(imgX, imgY, imgDim, imgDim, 'F');
        doc.setFontSize(6.5);
        doc.setTextColor(148, 163, 184);
        doc.text('No Img', imgX + 2, imgY + 6.5);
        doc.setFontSize(8.5);
      }
    } else {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(226, 232, 240);
      doc.rect(imgX, imgY, imgDim, imgDim, 'FD');
      doc.setFontSize(6.5);
      doc.setTextColor(148, 163, 184);
      doc.text('No Img', imgX + 2, imgY + 6.5);
      doc.setFontSize(8.5);
    }

    // Product Name
    x += colWidths.image;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    let pName = row.product;
    if (pName.length > 44) {
      pName = pName.substring(0, 42) + '…';
    }
    doc.text(pName, x, currentY + 9);

    // Color Swatch Rectangle + Color Name
    x += colWidths.product;
    const swatchRgb = row.colorHex ? hexToRgb(row.colorHex) : null;
    if (swatchRgb && row.colorName.toLowerCase() !== 'n/a') {
      const swatchDim = 3.8; // 3.8mm x 3.8mm rectangle swatch
      const swatchX = x;
      const swatchY = currentY + 6.0;

      doc.setFillColor(...swatchRgb);
      doc.setDrawColor(203, 213, 225); // Slate 300 subtle border
      doc.rect(swatchX, swatchY, swatchDim, swatchDim, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(row.colorName, swatchX + swatchDim + 2.5, currentY + 9);
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(row.colorName, x, currentY + 9);
    }

    // Size Name
    x += colWidths.color;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(row.sizeName, x, currentY + 9);

    // Total Orders
    x += colWidths.size;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...accentColor);
    doc.text(String(row.totalOrders), x + colWidths.orders - 2, currentY + 9, { align: 'right' });

    currentY += rowHeight;
  });

  // 5. Total Summary Row
  if (currentY + 10 > pageHeight - 16) {
    doc.addPage();
    currentY = margin;
  }

  doc.setFillColor(241, 245, 249);
  doc.rect(startX, currentY, tableWidth, 9, 'F');
  doc.setDrawColor(...primaryColor);
  doc.line(startX, currentY, startX + tableWidth, currentY);
  doc.line(startX, currentY + 9, startX + tableWidth, currentY + 9);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...primaryColor);
  doc.text('TOTAL', startX + 2, currentY + 6);

  const totalOrdersX = startX + colWidths.index + colWidths.image + colWidths.product + colWidths.color + colWidths.size;
  doc.setTextColor(...accentColor);
  doc.text(String(totalSalesSum), totalOrdersX + colWidths.orders - 2, currentY + 6, { align: 'right' });

  // 6. Page Numbers Footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);

    doc.text('Hotmix Admin Helper', margin, pageHeight - 8);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  // Save PDF
  doc.save(`inventory-sales-${Date.now()}.pdf`);
}

// ─────────────────────────────────────────────
//  React Button Component for PDF Generation
// ─────────────────────────────────────────────
export const GeneratePdfButton = ({ collectionName: _collectionName }: GeneratePdfButtonProps) => {
  const [selectedCount, setSelectedCount] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  const refreshCount = useCallback(() => {
    setSelectedCount(countSelectedInventorySalesRows());
  }, []);

  useEffect(() => {
    refreshCount();
    const interval = setInterval(refreshCount, 300);
    return () => clearInterval(interval);
  }, [refreshCount]);

  const handleClick = async () => {
    if (isGenerating) return;

    setIsGenerating(true);
    try {
      const { rows, isFiltered } = getInventorySalesData();

      if (rows.length === 0) {
        setToastMessage('No sales records found to export PDF.');
        setToastType('error');
        setShowToast(true);
        setTimeout(() => setShowToast(false), 3500);
        setIsGenerating(false);
        return;
      }

      await generateInventorySalesPDF(rows);

      const countLabel = isFiltered
        ? `${rows.length} selected item${rows.length > 1 ? 's' : ''}`
        : `all ${rows.length} product${rows.length > 1 ? 's' : ''}`;

      setToastMessage(`✓ Generated PDF report with images & colors for ${countLabel}!`);
      setToastType('success');
    } catch (err) {
      console.error('[HotMix] PDF generation error:', err);
      setToastMessage('Failed to generate PDF. Check console for details.');
      setToastType('error');
    } finally {
      setIsGenerating(false);
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3500);
    }
  };

  const bgColor = '#dc2626'; // PDF Crimson Red
  const borderColor = '#b91c1c';

  return (
    <>
      <button
        onClick={handleClick}
        disabled={isGenerating}
        title={
          selectedCount > 0
            ? `Generate PDF report for ${selectedCount} selected product${selectedCount > 1 ? 's' : ''}`
            : 'Generate PDF report for all products'
        }
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '0 16px',
          height: '40px',
          fontSize: '14px',
          fontWeight: '600',
          borderRadius: '6px',
          backgroundColor: bgColor,
          color: '#ffffff',
          border: `1px solid ${borderColor}`,
          cursor: isGenerating ? 'not-allowed' : 'pointer',
          marginRight: '12px',
          transition: 'all 0.15s ease',
          boxShadow: '0 1px 2px 0 rgba(0,0,0,0.05)',
          fontFamily: 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
          opacity: isGenerating ? 0.7 : 1,
        }}
        onMouseEnter={(e) => {
          if (!isGenerating) {
            e.currentTarget.style.backgroundColor = '#b91c1c';
            e.currentTarget.style.transform = 'translateY(-1px)';
            e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0,0,0,0.1)';
          }
        }}
        onMouseLeave={(e) => {
          if (!isGenerating) {
            e.currentTarget.style.backgroundColor = bgColor;
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow = '0 1px 2px 0 rgba(0,0,0,0.05)';
          }
        }}
        onMouseDown={(e) => { if (!isGenerating) e.currentTarget.style.transform = 'scale(0.97)'; }}
        onMouseUp={(e) => { if (!isGenerating) e.currentTarget.style.transform = 'translateY(-1px)'; }}
      >
        {/* PDF Icon */}
        {isGenerating ? (
          <svg
            style={{ marginRight: '6px', width: '16px', height: '16px', animation: 'hmxSpin 0.8s linear infinite' }}
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5"
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        ) : (
          <svg
            style={{ marginRight: '6px', width: '16px', height: '16px' }}
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
              d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
          </svg>
        )}

        {isGenerating
          ? 'Generating PDF…'
          : selectedCount > 0
          ? `Generate PDF (${selectedCount})`
          : 'Generate PDF'}
      </button>

      {/* Toast */}
      {showToast && (
        <div style={{
          position: 'fixed', bottom: '24px', right: '24px', zIndex: 99999,
          display: 'flex', alignItems: 'center',
          backgroundColor: toastType === 'success' ? '#1f2937' : '#7f1d1d',
          color: '#f9fafb',
          padding: '12px 20px', borderRadius: '8px',
          boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)',
          border: `1px solid ${toastType === 'success' ? '#374151' : '#991b1b'}`,
          fontFamily: 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
          fontSize: '14px', fontWeight: '500',
          animation: 'hmxSlideIn 0.3s ease-out forwards',
          pointerEvents: 'none', maxWidth: '380px',
        }}>
          <svg
            style={{
              marginRight: '8px', width: '20px', height: '20px',
              color: toastType === 'success' ? '#10b981' : '#f87171', flexShrink: 0
            }}
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            {toastType === 'success' ? (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
                d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            )}
          </svg>
          {toastMessage}
        </div>
      )}
    </>
  );
};
