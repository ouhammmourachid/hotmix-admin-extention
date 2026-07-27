import { useState, useEffect, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { fetchOrderItems, extractItemIds } from './tooltip';

// ─────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────
interface GenerateExcelButtonProps {
  collectionName: string;
}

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

    const id =
      row.getAttribute('data-id') ||
      row.getAttribute('data-record-id') ||
      pickField(rawFields, 'id', 'ID') ||
      `ORD${String(orders.length + 1).padStart(5, '0')}`;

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
//  React Button Component
// ─────────────────────────────────────────────
export const GenerateExcelButton = ({ collectionName: _collectionName }: GenerateExcelButtonProps) => {
  const [selectedCount, setSelectedCount] = useState(0);
  const [isGenerating, setIsGenerating]   = useState(false);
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

  const isDisabled = selectedCount === 0 || isGenerating;

  const handleClick = async () => {
    if (isDisabled) return;

    const orders = getSelectedOrders();
    if (orders.length === 0) {
      setToastMessage('No orders selected. Please check at least one row.');
      setToastType('error');
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3500);
      return;
    }

    setIsGenerating(true);
    try {
      await generateExcelFile(orders);
      setToastMessage(
        `✓ ${orders.length} order${orders.length > 1 ? 's' : ''} exported to Excel (.xlsx)!`
      );
      setToastType('success');
    } catch (err) {
      console.error('[HotMix] Excel generation error:', err);
      setToastMessage('Failed to generate Excel file. See console for details.');
      setToastType('error');
    } finally {
      setIsGenerating(false);
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3500);
    }
  };

  const bgColor     = isDisabled ? '#94a3b8' : '#107c41'; // Excel Green
  const borderColor = isDisabled ? '#7f94b0' : '#0b5a2f';

  return (
    <>
      <button
        onClick={handleClick}
        disabled={isDisabled}
        title={
          selectedCount === 0
            ? 'Select at least one order to generate Excel'
            : `Generate Excel file (.xlsx) for ${selectedCount} order${selectedCount > 1 ? 's' : ''}`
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
          cursor: isDisabled ? 'not-allowed' : 'pointer',
          marginRight: '12px',
          transition: 'all 0.15s ease',
          boxShadow: isDisabled ? 'none' : '0 1px 2px 0 rgba(0,0,0,0.05)',
          fontFamily: 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
          opacity: isDisabled ? 0.6 : 1,
        }}
        onMouseEnter={(e) => {
          if (!isDisabled) {
            e.currentTarget.style.backgroundColor = '#0e6c38';
            e.currentTarget.style.transform = 'translateY(-1px)';
            e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0,0,0,0.1)';
          }
        }}
        onMouseLeave={(e) => {
          if (!isDisabled) {
            e.currentTarget.style.backgroundColor = bgColor;
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow = '0 1px 2px 0 rgba(0,0,0,0.05)';
          }
        }}
        onMouseDown={(e) => { if (!isDisabled) e.currentTarget.style.transform = 'scale(0.97)'; }}
        onMouseUp={(e)   => { if (!isDisabled) e.currentTarget.style.transform = 'translateY(-1px)'; }}
      >
        {/* Icon */}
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
              d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        )}

        {isGenerating
          ? 'Generating Excel…'
          : selectedCount > 0
          ? `Generate Excel (${selectedCount})`
          : 'Generate Excel'}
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
          pointerEvents: 'none', maxWidth: '360px',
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
    </>
  );
};

// Aliases for compatibility
export const GenerateLabelsButton = GenerateExcelButton;
export const TestButton = GenerateExcelButton;
export { GeneratePdfButton } from './pdfButton';

