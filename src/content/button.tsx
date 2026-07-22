import { useState, useEffect, useCallback } from 'react';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';

// ─────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────
interface GenerateLabelsButtonProps {
  collectionName: string;
}

interface OrderRow {
  id: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  country: string;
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
    cells.forEach((cell, idx) => {
      const header = headers[idx] || `col_${idx}`;
      rawFields[header] = (cell.textContent || '').trim();
    });

    // Debug: log all available column names so you can check in DevTools
    console.log('[HotMix] Order row fields:', Object.keys(rawFields));

    const id =
      row.getAttribute('data-id') ||
      row.getAttribute('data-record-id') ||
      pickField(rawFields, 'id', 'ID') ||
      `ORD${String(orders.length + 1).padStart(5, '0')}`;

    orders.push({
      id,
      name:    pickField(rawFields, 'name', 'customer_name', 'full_name', 'nom', 'client', 'prenom', 'firstname', 'last_name'),
      phone:   pickField(rawFields, 'phone', 'phone_number', 'telephone', 'tel', 'mobile', 'gsm', 'numero', 'contact', 'cell'),
      address: pickField(rawFields, 'address', 'adresse', 'shipping_address', 'quartier', 'neighborhood', 'livraison', 'delivery_address'),
      city:    pickField(rawFields, 'city', 'ville', 'region'),
      country: pickField(rawFields, 'country', 'pays', 'maroc') || 'Maroc',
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
//  Barcode generation (JsBarcode → canvas → dataURL)
// ─────────────────────────────────────────────
function generateBarcodeDataUrl(text: string): string {
  const canvas = document.createElement('canvas');
  JsBarcode(canvas, text, {
    format: 'CODE128',
    displayValue: false,
    margin: 0,
    width: 2,
    height: 80,
    background: '#ffffff',
    lineColor: '#000000',
  });
  return canvas.toDataURL('image/png');
}

// ─────────────────────────────────────────────
//  QR code generation (async)
// ─────────────────────────────────────────────
async function generateQRDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    margin: 1,
    width: 200,
    color: { dark: '#000000', light: '#ffffff' },
  });
}

// Fixed QR URL — always points to hotmix.ma
const HOTMIX_QR_URL = 'https://hotmix.ma';

// The barcode value IS the raw PocketBase order ID (e.g. "1necghx4seg8cpx")

// ─────────────────────────────────────────────
//  PDF generation — one label per page (4×6 inch portrait)
// ─────────────────────────────────────────────
async function generateDeliveryLabelsPDF(orders: OrderRow[]) {
  // 4×6 inches: 101.6 × 152.4 mm  (standard shipping / thermal label)
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [101.6, 152.4] });

  const W = pdf.internal.pageSize.getWidth();   // 101.6
  const H = pdf.internal.pageSize.getHeight();  // 152.4

  const margin = 5;          // outer label margin
  const innerL = margin;     // left edge of content
  const innerR = W - margin; // right edge of content
  const contentW = innerR - innerL;

  // Generate the QR once — it's always the same URL
  const qrUrl = await generateQRDataUrl(HOTMIX_QR_URL);

  for (let i = 0; i < orders.length; i++) {
    if (i > 0) pdf.addPage();

    const order = orders[i];

    // Barcode value = raw order ID
    const barcodeUrl = generateBarcodeDataUrl(order.id);

    // ─────────────────────────────────────────────────────────
    //  Outer border
    // ─────────────────────────────────────────────────────────
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.5);
    pdf.rect(margin, margin, contentW, H - margin * 2);

    // ─────────────────────────────────────────────────────────
    //  Section 1 — Header (logo + QR)
    //  y: margin → margin + 35
    // ─────────────────────────────────────────────────────────
    const headerH = 35;
    const headerTop = margin;
    const headerBottom = headerTop + headerH;

    // QR code — left side, square 28×28, vertically centred
    const qrSize = 28;
    const qrX = innerL + 3;
    const qrY = headerTop + (headerH - qrSize) / 2;
    pdf.addImage(qrUrl, 'PNG', qrX, qrY, qrSize, qrSize);

    // HOTMIX logo — right of QR, vertically centred
    const logoX = qrX + qrSize + 6;
    const logoY = headerTop + 10;

    // "HOT" in black
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(22);
    pdf.setTextColor(0, 0, 0);
    pdf.text('HOT', logoX, logoY);

    // "MIX" in red — measure "HOT" width to position it
    const hotWidth = pdf.getTextWidth('HOT');
    pdf.setTextColor(220, 20, 20); // red
    pdf.text('MIX', logoX + hotWidth, logoY);

    // "X" with a slight diagonal strike — draw extra red stroke over it
    // (jsPDF doesn't support per-char styling; the red color covers it)

    // "hotmix.ma" subtitle
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(80, 80, 80);
    pdf.text('hotmix.ma', logoX, logoY + 8);

    // Divider after header
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.4);
    pdf.line(innerL, headerBottom, innerR, headerBottom);

    // ─────────────────────────────────────────────────────────
    //  Section 2 — DESTINATAIRE
    //  y: headerBottom → barcodeTop
    // ─────────────────────────────────────────────────────────
    const barcodeH = 32; // section 3 height
    const barcodeTop = H - margin - barcodeH;
    const destTop = headerBottom;
    // Section 2 spans destTop → barcodeTop

    const textL = innerL + 6;
    let ty = destTop + 10;

    // "DESTINATAIRE" small bold label
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(0, 0, 0);
    pdf.text('DESTINATAIRE', textL, ty);

    ty += 10;

    // ── Customer name — large bold ────────────────────────────
    const displayName = order.name || 'N/A';
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.setTextColor(0, 0, 0);
    pdf.text(displayName, textL, ty);

    ty += 10;

    // ── Phone ─────────────────────────────────────────────────
    if (order.phone) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(11);
      pdf.setTextColor(40, 40, 40);
      pdf.text(order.phone, textL, ty);
      ty += 9;
    }

    // ── Address (single field, may include city/country) ──────
    if (order.address) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(11);
      pdf.setTextColor(40, 40, 40);
      // Wrap long addresses across multiple lines (max width ~90mm)
      const addrLines = pdf.splitTextToSize(order.address, contentW - 12) as string[];
      pdf.text(addrLines, textL, ty);
    }

    // Divider before barcode
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.4);
    pdf.line(innerL, barcodeTop, innerR, barcodeTop);

    // ─────────────────────────────────────────────────────────
    //  Section 3 — Barcode
    //  y: barcodeTop → H - margin
    // ─────────────────────────────────────────────────────────
    const barcodeImgH = 16;
    const barcodeImgY = barcodeTop + 3;
    const barcodeImgW = contentW - 10;
    const barcodeImgX = innerL + 5;

    pdf.addImage(barcodeUrl, 'PNG', barcodeImgX, barcodeImgY, barcodeImgW, barcodeImgH);

    // Raw order ID below barcode
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(0, 0, 0);
    pdf.text(order.id, W / 2, barcodeImgY + barcodeImgH + 6, { align: 'center' });
  }

  pdf.save(`hotmix-labels-${Date.now()}.pdf`);
}

// ─────────────────────────────────────────────
//  React button component
// ─────────────────────────────────────────────
export const GenerateLabelsButton = ({ collectionName: _collectionName }: GenerateLabelsButtonProps) => {
  const [selectedCount, setSelectedCount]   = useState(0);
  const [isGenerating, setIsGenerating]     = useState(false);
  const [showToast, setShowToast]           = useState(false);
  const [toastMessage, setToastMessage]     = useState('');
  const [toastType, setToastType]           = useState<'success' | 'error'>('success');

  // Poll DOM for checkbox changes every 300ms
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
      await generateDeliveryLabelsPDF(orders);
      setToastMessage(
        `✓ ${orders.length} delivery label${orders.length > 1 ? 's' : ''} generated!`
      );
      setToastType('success');
    } catch (err) {
      console.error('[HotMix] PDF generation error:', err);
      setToastMessage('Failed to generate PDF. See console for details.');
      setToastType('error');
    } finally {
      setIsGenerating(false);
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3500);
    }
  };

  // Styles
  const bgColor     = isDisabled ? '#94a3b8' : '#4f46e5';
  const borderColor = isDisabled ? '#7f94b0' : '#4338ca';

  return (
    <>
      <button
        onClick={handleClick}
        disabled={isDisabled}
        title={
          selectedCount === 0
            ? 'Select at least one order to generate labels'
            : `Generate delivery labels for ${selectedCount} order${selectedCount > 1 ? 's' : ''}`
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
            e.currentTarget.style.backgroundColor = '#4338ca';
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
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5"
              d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
          </svg>
        )}

        {isGenerating
          ? 'Generating…'
          : selectedCount > 0
          ? `Generate Labels (${selectedCount})`
          : 'Generate Labels'}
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

// Backward-compat alias used by index.tsx
export const TestButton = GenerateLabelsButton;
