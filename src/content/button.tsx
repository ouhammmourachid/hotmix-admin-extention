import { useState, useEffect, useCallback } from 'react';
import * as XLSX from 'xlsx';
import PocketBase from 'pocketbase';
import { fetchOrderItems, extractItemIds } from './tooltip';

// ─────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────
interface OrdersActionsProps {
  collectionName?: string;
}
export type GenerateExcelButtonProps = OrdersActionsProps;

interface OrderRow {
  id: string;
  client: string;
  phone: string;
  city: string;
  address: string;
  productRaw: string;
  price: string;
  comment: string;
  itemIds: string[];
  rawFields: Record<string, string>;
}

// ─────────────────────────────────────────────
//  Field extraction helpers
// ─────────────────────────────────────────────
/** Try a list of possible field-name aliases and return the first match */
function pickField(fields: Record<string, string>, ...aliases: string[]): string {
  for (const alias of aliases) {
    const lower = alias.toLowerCase();
    for (const key of Object.keys(fields)) {
      if (key.toLowerCase() === lower) return fields[key] || '';
    }
  }
  return '';
}

/** Read all checked table rows and build OrderRow objects */
function getSelectedOrders(): OrderRow[] {
  const orders: OrderRow[] = [];

  const checkedBoxes = Array.from(
    document.querySelectorAll<HTMLInputElement>(
      'table tbody tr input[type="checkbox"]:checked'
    )
  );

  for (const checkbox of checkedBoxes) {
    const row = checkbox.closest('tr');
    if (!row) continue;

    const cells = Array.from(row.querySelectorAll('td'));
    const table = row.closest('table');
    const headers = table
      ? Array.from(table.querySelectorAll('thead th')).map(
          (th) => (th.textContent || '').trim()
        )
      : [];

    const rawFields: Record<string, string> = {};
    let itemsCellEl: HTMLElement | null = null;

    cells.forEach((cell, idx) => {
      const header = headers[idx] || `col_${idx}`;
      const headerLower = header.toLowerCase();
      rawFields[header] = (cell.textContent || '').trim();

      if (headerLower === 'items' || headerLower === 'item' || headerLower === 'order_items' || headerLower === 'produit') {
        itemsCellEl = cell as HTMLElement;
      }
    });

    let recordId = '';

    // 1. Check data attributes on tr
    recordId =
      row.getAttribute('data-id') ||
      row.getAttribute('data-record-id') ||
      (row as HTMLElement).dataset?.id ||
      (row as HTMLElement).dataset?.recordId || '';

    // 2. Check specific id column (col-field-id or header === 'id')
    if (!recordId) {
      for (let idx = 0; idx < cells.length; idx++) {
        const cell = cells[idx];
        const header = (headers[idx] || '').toLowerCase().trim();
        if (cell.classList.contains('col-field-id') || header === 'id' || header === 'record id' || header === 'id_record') {
          const text = (cell.textContent || '').trim();
          const match = text.match(/\b[a-z0-9]{15}\b/i);
          if (match) { recordId = match[0]; break; }
        }
      }
    }

    // 3. Check pickField for 'id' or 'ID' in rawFields
    if (!recordId) {
      const picked = pickField(rawFields, 'id', 'ID');
      if (picked && /^[a-z0-9]{15}$/i.test(picked.trim())) {
        recordId = picked.trim();
      }
    }

    // 4. Check links on tr, EXCLUDING links in items columns
    if (!recordId) {
      const recordLinks = Array.from(row.querySelectorAll<HTMLAnchorElement>('a[href*="recordId="], a[href*="/records/"]'));
      for (const link of recordLinks) {
        const parentTd = link.closest('td');
        if (parentTd) {
          const cellIndex = cells.indexOf(parentTd as HTMLTableCellElement);
          const header = (headers[cellIndex] || '').toLowerCase().trim();
          if (header === 'items' || header === 'item' || header === 'order_items' || header === 'produit' || parentTd.classList.contains('col-field-items')) {
            continue; // Skip links inside items column!
          }
        }
        const href = link.getAttribute('href') || '';
        const match = href.match(/[?&]recordId=([a-z0-9]{15})/i) || href.match(/\/records\/[^/]+\/([a-z0-9]{15})/i) || href.match(/\/records\/([a-z0-9]{15})/i);
        if (match && match[1]) { recordId = match[1]; break; }
      }
    }

    // 5. Scan td cells excluding items columns to avoid picking order_items IDs
    if (!recordId) {
      for (let idx = 0; idx < cells.length; idx++) {
        const cell = cells[idx];
        const header = (headers[idx] || '').toLowerCase().trim();
        if (header === 'items' || header === 'item' || header === 'order_items' || header === 'produit' || cell.classList.contains('col-field-items')) {
          continue; // Skip items column
        }
        const text = (cell.textContent || '').trim();
        if (/^[a-z0-9]{15}$/i.test(text)) {
          recordId = text;
          break;
        }
      }
    }

    const id = recordId || `ORD${String(orders.length + 1).padStart(5, '0')}`;

    // Extract item IDs if present in items cell or row
    const itemIds = itemsCellEl ? extractItemIds(itemsCellEl) : extractItemIds(row as HTMLElement);

    orders.push({
      id,
      client:     pickField(rawFields, 'full_name', 'name', 'customer_name', 'nom', 'client', 'prenom', 'firstname', 'last_name'),
      phone:      pickField(rawFields, 'phone_number', 'phone', 'telephone', 'tel', 'mobile', 'gsm', 'numero', 'contact', 'cell'),
      city:       pickField(rawFields, 'city', 'ville', 'region'),
      address:    pickField(rawFields, 'address', 'adresse', 'shipping_address', 'quartier', 'neighborhood', 'livraison', 'delivery_address'),
      productRaw: pickField(rawFields, 'items', 'item', 'order_items', 'product', 'produit', 'products'),
      price:      pickField(rawFields, 'total_price', 'price', 'total', 'prix', 'montant', 'amount'),
      comment:    pickField(rawFields, 'comment', 'commentaire', 'notes', 'note', 'status', 'description', 'remark'),
      itemIds,
      rawFields,
    });
  }

  return orders;
}

function countSelectedOrders(): number {
  return document.querySelectorAll<HTMLInputElement>(
    'table tbody tr input[type="checkbox"]:checked'
  ).length;
}

// ── Status Update API Helper (using PocketBase SDK) ──────
function getActiveCollectionParam(): string {
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  const match = hash.match(/[?&]collection=([^&]+)/) || search.match(/[?&]collection=([^&]+)/);
  if (match && match[1]) {
    return decodeURIComponent(match[1]);
  }
  return '';
}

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

function getPocketBaseClient(): PocketBase {
  const pb = new PocketBase(window.location.origin);
  const token = findAuthToken();
  if (token) {
    pb.authStore.save(token, null);
  }
  return pb;
}

async function updateOrdersStatus(
  orders: OrderRow[],
  statusValue: string,
  collectionName: string = 'orders'
): Promise<{ successCount: number; failCount: number }> {
  const pb = getPocketBaseClient();
  let successCount = 0;
  let failCount = 0;

  const targetCollection = collectionName || getActiveCollectionParam() || 'orders';

  for (const order of orders) {
    if (!order.id) continue;
    let updated = false;

    try {
      await pb.collection(targetCollection).update(order.id, { status: statusValue });
      updated = true;
    } catch (err) {
      console.warn(`[HotMix] Failed update via collection '${targetCollection}' for ${order.id}, trying fallback 'orders':`, err);
      if (targetCollection !== 'orders') {
        try {
          await pb.collection('orders').update(order.id, { status: statusValue });
          updated = true;
        } catch (err2) {
          console.error(`[HotMix] Fallback collection 'orders' update failed for ${order.id}:`, err2);
        }
      }
    }

    if (updated) {
      successCount++;
    } else {
      failCount++;
    }
  }

  return { successCount, failCount };
}

// ─────────────────────────────────────────────
//  Excel (.xlsx) Generation & Export
// ─────────────────────────────────────────────
async function generateExcelFile(orders: OrderRow[]) {
  const formattedRows = [];

  for (const order of orders) {
    let productDetails = '';

    if (order.itemIds && order.itemIds.length > 0) {
      try {
        const itemRecords = await fetchOrderItems(order.itemIds);
        const itemSummaries: string[] = [];

        for (const item of itemRecords) {
          const productObj = (item.product ?? item['expand_product']) as Record<string, unknown> | undefined;
          const sizeObj    = (item.size    ?? item['expand_size'])    as Record<string, unknown> | undefined;
          const colorObj   = (item.color   ?? item['expand_color'])   as Record<string, unknown> | undefined;

          const pName = (productObj && typeof productObj.name === 'string' ? productObj.name : '') ||
                        (item.product_name ? String(item.product_name) : '') || 'Produit';
          const sName = (sizeObj && typeof sizeObj.name === 'string' ? sizeObj.name : '') ||
                        (sizeObj && typeof sizeObj.label === 'string' ? sizeObj.label : '');
          const cName = (colorObj && typeof colorObj.name === 'string' ? colorObj.name : '') ||
                        (colorObj && typeof colorObj.label === 'string' ? colorObj.label : '');

          const qty = item.quantity ?? item.qty ?? 1;

          const variantParts = [sName, cName].filter(Boolean);
          const variantStr = variantParts.length > 0 ? ` (${variantParts.join(', ')})` : '';
          const qtyStr = qty ? ` x${qty}` : '';

          itemSummaries.push(`${pName}${variantStr}${qtyStr}`);
        }

        if (itemSummaries.length > 0) {
          productDetails = itemSummaries.join(' + ');
        }
      } catch (e) {
        console.warn('[HotMix] Error fetching order items for Excel:', e);
      }
    }

    if (!productDetails) {
      productDetails = order.productRaw || '';
    }

    formattedRows.push({
      'Client':      order.client || '',
      'Téléphone':   order.phone  || '',
      'Ville':       order.city   || '',
      'Adresse':     order.address || '',
      'Produit':     productDetails,
      'Prix':        order.price ? (isNaN(Number(order.price)) ? order.price : Number(order.price)) : '',
      'Commentaire': '',
    });
  }

  // Create worksheet with explicit header order
  const worksheet = XLSX.utils.json_to_sheet(formattedRows, {
    header: ['Client', 'Téléphone', 'Ville', 'Adresse', 'Produit', 'Prix', 'Commentaire']
  });

  // Define column widths for Excel
  worksheet['!cols'] = [
    { wch: 22 }, // Client
    { wch: 18 }, // Téléphone
    { wch: 18 }, // Ville
    { wch: 40 }, // Adresse
    { wch: 50 }, // Produit
    { wch: 12 }, // Prix
    { wch: 20 }, // Commentaire
  ];

  // Set Téléphone cells as explicit string type ('s') to preserve leading zero
  const ref = worksheet['!ref'];
  if (ref) {
    const range = XLSX.utils.decode_range(ref);
    for (let R = range.s.r + 1; R <= range.e.r; ++R) {
      const phoneCellRef = XLSX.utils.encode_cell({ r: R, c: 1 }); // Column B (index 1)
      if (worksheet[phoneCellRef]) {
        worksheet[phoneCellRef].t = 's'; // Force string type
        worksheet[phoneCellRef].z = '@'; // Force text format
      }
    }
  }

  // Create workbook and write .xlsx file
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Orders');

  XLSX.writeFile(workbook, `orders-${Date.now()}.xlsx`);
}

// ─────────────────────────────────────────────
//  React Button Components
// ─────────────────────────────────────────────

interface OrdersActionsProps {
  collectionName?: string;
}

export const OrdersActions = ({ collectionName = 'orders' }: OrdersActionsProps) => {
  const [selectedCount, setSelectedCount] = useState(0);
  const [activeAction, setActiveAction]   = useState<'excel' | 'preparing' | 'shipped' | null>(null);
  const [showToast, setShowToast]         = useState(false);
  const [toastMessage, setToastMessage]   = useState('');
  const [toastType, setToastType]         = useState<'success' | 'error'>('success');

  const refreshCount = useCallback(() => {
    setSelectedCount(countSelectedOrders());
  }, []);

  useEffect(() => {
    refreshCount();
    const interval = setInterval(refreshCount, 300);
    return () => clearInterval(interval);
  }, [refreshCount]);

  const isDisabled = selectedCount === 0 || activeAction !== null;

  const triggerToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToastMessage(msg);
    setToastType(type);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 3800);
  };

  // Excel handler
  const handleGenerateExcel = async () => {
    if (isDisabled) return;
    const orders = getSelectedOrders();
    if (orders.length === 0) {
      triggerToast('No orders selected. Please check at least one row.', 'error');
      return;
    }

    setActiveAction('excel');
    try {
      await generateExcelFile(orders);
      triggerToast(`✓ ${orders.length} order${orders.length > 1 ? 's' : ''} exported to Excel (.xlsx)!`);
    } catch (err) {
      console.error('[HotMix] Excel generation error:', err);
      triggerToast('Failed to generate Excel file. See console for details.', 'error');
    } finally {
      setActiveAction(null);
    }
  };

  // Status Change handler
  const handleUpdateStatus = async (targetStatus: 'preparing' | 'shipped') => {
    if (isDisabled) return;
    const orders = getSelectedOrders();
    if (orders.length === 0) {
      triggerToast('No orders selected. Please check at least one row.', 'error');
      return;
    }

    setActiveAction(targetStatus);
    const statusLabel = targetStatus.charAt(0).toUpperCase() + targetStatus.slice(1);
    try {
      const { successCount, failCount } = await updateOrdersStatus(orders, targetStatus, collectionName);
      if (failCount === 0) {
        triggerToast(`✓ ${successCount} order${successCount > 1 ? 's' : ''} set to ${statusLabel}!`);
      } else if (successCount > 0) {
        triggerToast(`⚠️ ${successCount} order${successCount > 1 ? 's' : ''} set to ${statusLabel} (${failCount} failed).`, 'error');
      } else {
        triggerToast(`❌ Failed to update order status to ${statusLabel}.`, 'error');
      }

      // Update visible row status in DOM if table cells exist
      const checkedBoxes = Array.from(
        document.querySelectorAll<HTMLInputElement>('table tbody tr input[type="checkbox"]:checked')
      );
      checkedBoxes.forEach(checkbox => {
        const row = checkbox.closest('tr');
        if (row) {
          const cells = Array.from(row.querySelectorAll('td'));
          const statusCell = cells.find(cell => cell.classList.contains('col-field-status') || cell.getAttribute('data-field') === 'status');
          if (statusCell) {
            const txtEl = statusCell.querySelector('.txt, span, label') || statusCell;
            txtEl.textContent = statusLabel;
          }
        }
      });
    } catch (err) {
      console.error(`[HotMix] Status update error (${targetStatus}):`, err);
      triggerToast(`Failed to update orders to ${statusLabel}.`, 'error');
    } finally {
      setActiveAction(null);
    }
  };

  // Button Style Generator
  const getButtonStyle = (
    baseBg: string,
    _hoverBg: string,
    borderColor: string,
    isThisActionActive: boolean
  ): React.CSSProperties => {
    const disabledState = selectedCount === 0 || (activeAction !== null && !isThisActionActive);
    return {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '0 16px',
      height: '40px',
      fontSize: '14px',
      fontWeight: '600',
      borderRadius: '6px',
      backgroundColor: disabledState ? '#94a3b8' : baseBg,
      color: '#ffffff',
      border: `1px solid ${disabledState ? '#7f94b0' : borderColor}`,
      cursor: disabledState ? 'not-allowed' : 'pointer',
      marginRight: '10px',
      transition: 'all 0.15s ease',
      boxShadow: disabledState ? 'none' : '0 1px 2px 0 rgba(0,0,0,0.08)',
      fontFamily: 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      opacity: disabledState ? 0.6 : 1,
    };
  };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
      {/* 1. Generate Excel Button */}
      <button
        onClick={handleGenerateExcel}
        disabled={selectedCount === 0 || activeAction !== null}
        title={
          selectedCount === 0
            ? 'Select at least one order to generate Excel'
            : `Generate Excel file (.xlsx) for ${selectedCount} order${selectedCount > 1 ? 's' : ''}`
        }
        style={getButtonStyle('#107c41', '#0e6c38', '#0b5a2f', activeAction === 'excel')}
        onMouseEnter={(e) => {
          if (selectedCount > 0 && activeAction === null) {
            e.currentTarget.style.backgroundColor = '#0e6c38';
            e.currentTarget.style.transform = 'translateY(-1px)';
            e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0,0,0,0.12)';
          }
        }}
        onMouseLeave={(e) => {
          if (selectedCount > 0 && activeAction === null) {
            e.currentTarget.style.backgroundColor = '#107c41';
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow = '0 1px 2px 0 rgba(0,0,0,0.08)';
          }
        }}
        onMouseDown={(e) => { if (selectedCount > 0 && activeAction === null) e.currentTarget.style.transform = 'scale(0.97)'; }}
        onMouseUp={(e)   => { if (selectedCount > 0 && activeAction === null) e.currentTarget.style.transform = 'translateY(-1px)'; }}
      >
        {activeAction === 'excel' ? (
          <svg style={{ marginRight: '6px', width: '16px', height: '16px', animation: 'hmxSpin 0.8s linear infinite' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        ) : (
          <svg style={{ marginRight: '6px', width: '16px', height: '16px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        )}
        {activeAction === 'excel'
          ? 'Generating Excel…'
          : selectedCount > 0
          ? `Excel (${selectedCount})`
          : 'Generate Excel'}
      </button>

      {/* 2. Preparing Button */}
      <button
        onClick={() => handleUpdateStatus('preparing')}
        disabled={selectedCount === 0 || activeAction !== null}
        title={
          selectedCount === 0
            ? 'Select at least one order to set status to Preparing'
            : `Set status to Preparing for ${selectedCount} order${selectedCount > 1 ? 's' : ''}`
        }
        style={getButtonStyle('#d97706', '#b45309', '#92400e', activeAction === 'preparing')}
        onMouseEnter={(e) => {
          if (selectedCount > 0 && activeAction === null) {
            e.currentTarget.style.backgroundColor = '#b45309';
            e.currentTarget.style.transform = 'translateY(-1px)';
            e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0,0,0,0.12)';
          }
        }}
        onMouseLeave={(e) => {
          if (selectedCount > 0 && activeAction === null) {
            e.currentTarget.style.backgroundColor = '#d97706';
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow = '0 1px 2px 0 rgba(0,0,0,0.08)';
          }
        }}
        onMouseDown={(e) => { if (selectedCount > 0 && activeAction === null) e.currentTarget.style.transform = 'scale(0.97)'; }}
        onMouseUp={(e)   => { if (selectedCount > 0 && activeAction === null) e.currentTarget.style.transform = 'translateY(-1px)'; }}
      >
        {activeAction === 'preparing' ? (
          <svg style={{ marginRight: '6px', width: '16px', height: '16px', animation: 'hmxSpin 0.8s linear infinite' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        ) : (
          <svg style={{ marginRight: '6px', width: '16px', height: '16px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
          </svg>
        )}
        {activeAction === 'preparing'
          ? 'Updating…'
          : selectedCount > 0
          ? `Preparing (${selectedCount})`
          : 'Preparing'}
      </button>

      {/* 3. Shipped Button */}
      <button
        onClick={() => handleUpdateStatus('shipped')}
        disabled={selectedCount === 0 || activeAction !== null}
        title={
          selectedCount === 0
            ? 'Select at least one order to set status to Shipped'
            : `Set status to Shipped for ${selectedCount} order${selectedCount > 1 ? 's' : ''}`
        }
        style={getButtonStyle('#2563eb', '#1d4ed8', '#1e40af', activeAction === 'shipped')}
        onMouseEnter={(e) => {
          if (selectedCount > 0 && activeAction === null) {
            e.currentTarget.style.backgroundColor = '#1d4ed8';
            e.currentTarget.style.transform = 'translateY(-1px)';
            e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0,0,0,0.12)';
          }
        }}
        onMouseLeave={(e) => {
          if (selectedCount > 0 && activeAction === null) {
            e.currentTarget.style.backgroundColor = '#2563eb';
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow = '0 1px 2px 0 rgba(0,0,0,0.08)';
          }
        }}
        onMouseDown={(e) => { if (selectedCount > 0 && activeAction === null) e.currentTarget.style.transform = 'scale(0.97)'; }}
        onMouseUp={(e)   => { if (selectedCount > 0 && activeAction === null) e.currentTarget.style.transform = 'translateY(-1px)'; }}
      >
        {activeAction === 'shipped' ? (
          <svg style={{ marginRight: '6px', width: '16px', height: '16px', animation: 'hmxSpin 0.8s linear infinite' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        ) : (
          <svg style={{ marginRight: '6px', width: '16px', height: '16px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16V6a1 1 0 00-1-1H3a1 1 0 00-1 1v10a1 1 0 001 1h1m8-1a2 2 0 104 0m-4 0H9m4 0a2 2 0 11-4 0m6 0h1a1 1 0 001-1v-3a1 1 0 00-.293-.707l-3-3A1 1 0 0016 7h-3v8z" />
          </svg>
        )}
        {activeAction === 'shipped'
          ? 'Updating…'
          : selectedCount > 0
          ? `Shipped (${selectedCount})`
          : 'Shipped'}
      </button>

      {/* Toast Notification */}
      {showToast && (
        <div style={{
          position: 'fixed', bottom: '24px', right: '24px', zIndex: 99999,
          display: 'flex', alignItems: 'center',
          backgroundColor: toastType === 'success' ? '#1f2937' : '#7f1d1d',
          color: '#f9fafb',
          padding: '12px 20px', borderRadius: '8px',
          boxShadow: '0 10px 15px -3px rgba(0,0,0,0.15)',
          border: `1px solid ${toastType === 'success' ? '#374151' : '#991b1b'}`,
          fontFamily: 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
          fontSize: '14px', fontWeight: '500',
          animation: 'hmxSlideIn 0.3s ease-out forwards',
          pointerEvents: 'none', maxWidth: '380px',
        }}>
          <style>{`
            @keyframes hmxSlideIn {
              from { transform: translateY(100%) scale(0.9); opacity: 0; }
              to   { transform: translateY(0) scale(1);      opacity: 1; }
            }
            @keyframes hmxSpin {
              from { transform: rotate(0deg); }
              to   { transform: rotate(360deg); }
            }
          `}</style>
          <svg
            style={{ marginRight: '8px', width: '20px', height: '20px',
              color: toastType === 'success' ? '#10b981' : '#f87171', flexShrink: 0 }}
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
    </div>
  );
};

export const GenerateExcelButton = (props: OrdersActionsProps) => <OrdersActions {...props} />;

// Aliases for compatibility
export const GenerateLabelsButton = OrdersActions;
export const TestButton = OrdersActions;
export { GeneratePdfButton } from './pdfButton';


