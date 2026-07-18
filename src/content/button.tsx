import { useState, useEffect, useCallback } from 'react';
import { jsPDF } from 'jspdf';

interface GenerateLabelsButtonProps {
  collectionName: string;
}

interface OrderData {
  id: string;
  fields: Record<string, string>;
}

// Extract selected order rows from the PocketBase table
function getSelectedOrders(): OrderData[] {
  const orders: OrderData[] = [];

  // Find all checked checkboxes in the table rows
  const checkedBoxes = Array.from(
    document.querySelectorAll<HTMLInputElement>(
      'table tbody tr input[type="checkbox"]:checked, .table tbody tr input[type="checkbox"]:checked'
    )
  );

  for (const checkbox of checkedBoxes) {
    const row = checkbox.closest('tr');
    if (!row) continue;

    const cells = Array.from(row.querySelectorAll('td'));
    const fields: Record<string, string> = {};

    // Try to get column headers
    const table = row.closest('table');
    const headers = table
      ? Array.from(table.querySelectorAll('thead th')).map(
          (th) => (th.textContent || '').trim()
        )
      : [];

    cells.forEach((cell, index) => {
      const header = headers[index] || `field_${index}`;
      const text = (cell.textContent || '').trim();
      if (text && header !== '' && !header.startsWith('field_0')) {
        fields[header] = text;
      }
    });

    // Use row's data-id attribute or a generated ID
    const rowId =
      row.getAttribute('data-id') ||
      row.getAttribute('data-record-id') ||
      `order-${orders.length + 1}`;

    orders.push({ id: rowId, fields });
  }

  return orders;
}

// Count currently selected rows
function countSelectedOrders(): number {
  return document.querySelectorAll<HTMLInputElement>(
    'table tbody tr input[type="checkbox"]:checked, .table tbody tr input[type="checkbox"]:checked'
  ).length;
}

// Generate a PDF with one delivery label per selected order
function generateDeliveryLabelsPDF(orders: OrderData[], collectionName: string) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();

  orders.forEach((order, index) => {
    if (index > 0) pdf.addPage();

    const margin = 15;
    const labelWidth = pageWidth - margin * 2;
    const labelHeight = pageHeight - margin * 2;

    // ── Background ──────────────────────────────────────────────
    pdf.setFillColor(248, 249, 252);
    pdf.roundedRect(margin, margin, labelWidth, labelHeight, 6, 6, 'F');

    // ── Header bar ──────────────────────────────────────────────
    pdf.setFillColor(79, 70, 229); // indigo-600
    pdf.roundedRect(margin, margin, labelWidth, 22, 6, 6, 'F');
    pdf.setFillColor(79, 70, 229);
    pdf.rect(margin, margin + 10, labelWidth, 12, 'F'); // square bottom corners

    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.text('DELIVERY LABEL', margin + 8, margin + 14);

    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'normal');
    pdf.text(
      `${collectionName.toUpperCase()} · Label ${index + 1} of ${orders.length}`,
      pageWidth - margin - 8,
      margin + 14,
      { align: 'right' }
    );

    // ── Order ID badge ───────────────────────────────────────────
    const idY = margin + 30;
    pdf.setFillColor(238, 242, 255); // indigo-100
    pdf.roundedRect(margin + 5, idY - 6, 80, 12, 4, 4, 'F');
    pdf.setTextColor(79, 70, 229);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text('ORDER ID', margin + 10, idY);
    pdf.setFontSize(11);
    pdf.text(order.id, margin + 10, idY + 7);

    // ── Date ────────────────────────────────────────────────────
    pdf.setTextColor(100, 116, 139);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(
      `Generated: ${new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })}`,
      pageWidth - margin - 5,
      idY + 2,
      { align: 'right' }
    );

    // ── Divider ──────────────────────────────────────────────────
    const dividerY = idY + 16;
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.4);
    pdf.line(margin + 5, dividerY, pageWidth - margin - 5, dividerY);

    // ── Fields ───────────────────────────────────────────────────
    let currentY = dividerY + 10;
    const colGap = 5;
    const col1X = margin + 5;
    const col2X = pageWidth / 2 + colGap;
    let isLeft = true;

    const fieldEntries = Object.entries(order.fields).filter(
      ([key]) =>
        !key.startsWith('field_') &&
        key !== '' &&
        key.toLowerCase() !== 'actions'
    );

    for (const [key, value] of fieldEntries) {
      const x = isLeft ? col1X : col2X;
      const rowY = currentY;

      // Field label
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(148, 163, 184);
      pdf.text(key.toUpperCase(), x, rowY);

      // Field value
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10);
      pdf.setTextColor(30, 41, 59);
      const truncated =
        value.length > 35 ? value.substring(0, 32) + '...' : value;
      pdf.text(truncated, x, rowY + 7);

      if (!isLeft) {
        currentY += 20;
      }
      isLeft = !isLeft;

      if (currentY > pageHeight - margin - 30) break;
    }

    // ── Barcode-style decorative strip ───────────────────────────
    const barcodeY = pageHeight - margin - 28;
    pdf.setFillColor(30, 41, 59);
    for (let i = 0; i < 60; i++) {
      const barX = margin + 5 + i * 2.9;
      const barHeight = i % 3 === 0 ? 14 : i % 2 === 0 ? 10 : 12;
      pdf.setFillColor(i % 5 === 0 ? 79 : 30, i % 5 === 0 ? 70 : 41, 229);
      pdf.rect(barX, barcodeY, 1.5, barHeight, 'F');
    }

    // ── Footer ───────────────────────────────────────────────────
    pdf.setFillColor(79, 70, 229);
    pdf.rect(margin, pageHeight - margin - 10, labelWidth, 10, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text(
      `HotMix Admin  ·  ${collectionName}  ·  ID: ${order.id}`,
      pageWidth / 2,
      pageHeight - margin - 3,
      { align: 'center' }
    );
  });

  pdf.save(`delivery-labels-${collectionName}-${Date.now()}.pdf`);
}

export const GenerateLabelsButton = ({
  collectionName,
}: GenerateLabelsButtonProps) => {
  const [selectedCount, setSelectedCount] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  // Poll for checkbox selection changes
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
      setToastMessage('No orders selected. Please select at least one order.');
      setToastType('error');
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3500);
      return;
    }

    setIsGenerating(true);
    try {
      generateDeliveryLabelsPDF(orders, collectionName);
      setToastMessage(
        `✓ Generated ${orders.length} delivery label${orders.length > 1 ? 's' : ''} successfully!`
      );
      setToastType('success');
    } catch (err) {
      console.error('[PB Helper] PDF generation error:', err);
      setToastMessage('Failed to generate PDF. See console for details.');
      setToastType('error');
    } finally {
      setIsGenerating(false);
      setShowToast(true);
      setTimeout(() => setShowToast(false), 3500);
    }
  };

  const bgColor = isDisabled ? '#94a3b8' : '#4f46e5';
  const borderColor = isDisabled ? '#7f94b0' : '#4338ca';
  const cursorStyle = isDisabled ? 'not-allowed' : 'pointer';
  const hoverBg = '#4338ca';

  return (
    <>
      <button
        onClick={handleClick}
        disabled={isDisabled}
        title={
          selectedCount === 0
            ? 'Select at least one order to generate labels'
            : `Generate delivery labels for ${selectedCount} selected order${selectedCount > 1 ? 's' : ''}`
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
          cursor: cursorStyle,
          marginRight: '12px',
          transition: 'all 0.15s ease',
          boxShadow: isDisabled
            ? 'none'
            : '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
          fontFamily:
            'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          opacity: isDisabled ? 0.65 : 1,
        }}
        onMouseEnter={(e) => {
          if (!isDisabled) {
            e.currentTarget.style.backgroundColor = hoverBg;
            e.currentTarget.style.transform = 'translateY(-1px)';
            e.currentTarget.style.boxShadow =
              '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)';
          }
        }}
        onMouseLeave={(e) => {
          if (!isDisabled) {
            e.currentTarget.style.backgroundColor = bgColor;
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow =
              '0 1px 2px 0 rgba(0, 0, 0, 0.05)';
          }
        }}
        onMouseDown={(e) => {
          if (!isDisabled) {
            e.currentTarget.style.transform = 'translateY(1px) scale(0.98)';
          }
        }}
        onMouseUp={(e) => {
          if (!isDisabled) {
            e.currentTarget.style.transform = 'translateY(-1px) scale(1)';
          }
        }}
      >
        {/* PDF / label icon */}
        {isGenerating ? (
          <svg
            style={{
              marginRight: '6px',
              width: '16px',
              height: '16px',
              animation: 'pbHelperSpin 0.8s linear infinite',
            }}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.5"
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            />
          </svg>
        ) : (
          <svg
            style={{ marginRight: '6px', width: '16px', height: '16px' }}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.5"
              d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
            />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M9 13h6m-3-3v6"
            />
          </svg>
        )}

        {isGenerating
          ? 'Generating…'
          : selectedCount > 0
          ? `Generate Labels (${selectedCount})`
          : 'Generate Labels'}
      </button>

      {/* Toast notification */}
      {showToast && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            backgroundColor: toastType === 'success' ? '#1f2937' : '#7f1d1d',
            color: '#f9fafb',
            padding: '12px 20px',
            borderRadius: '8px',
            boxShadow:
              '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
            border: `1px solid ${toastType === 'success' ? '#374151' : '#991b1b'}`,
            fontFamily:
              'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            fontSize: '14px',
            fontWeight: '500',
            animation: 'pbHelperSlideIn 0.3s ease-out forwards',
            pointerEvents: 'none',
            maxWidth: '360px',
          }}
        >
          <style>{`
            @keyframes pbHelperSlideIn {
              from { transform: translateY(100%) scale(0.9); opacity: 0; }
              to   { transform: translateY(0) scale(1);   opacity: 1; }
            }
            @keyframes pbHelperSpin {
              from { transform: rotate(0deg); }
              to   { transform: rotate(360deg); }
            }
          `}</style>
          <svg
            style={{
              marginRight: '8px',
              width: '20px',
              height: '20px',
              color: toastType === 'success' ? '#10b981' : '#f87171',
              flexShrink: 0,
            }}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            {toastType === 'success' ? (
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            ) : (
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            )}
          </svg>
          {toastMessage}
        </div>
      )}
    </>
  );
};

// Keep the old export name as alias for backward compat
export const TestButton = GenerateLabelsButton;
