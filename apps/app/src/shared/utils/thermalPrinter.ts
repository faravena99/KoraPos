import { Platform } from 'react-native';
import { formatCLP } from '../api/bffClient';
import { BRAND_NAME } from '../theme/tokens';

export interface PrintableReceipt {
  receiptNumber: string;
  subtotalAmount: number;
  taxAmount: number;
  discountAmount?: number;
  totalAmount: number;
  changeAmount: number;
  createdAt?: string;
  offlinePending?: boolean;
  items: Array<{
    productName: string;
    quantity: number;
    unitPrice?: number;
    lineTotal: number;
  }>;
}

export interface PrintableZReport {
  sessionId?: string;
  openingAmount: number;
  salesCount: number;
  salesTotal: number;
  cashSalesTotal: number;
  cashInTotal?: number;
  cashOutTotal?: number;
  cardSalesTotal: number;
  cardCountedAmount?: number;
  cardDifferenceAmount?: number;
  transferSalesTotal: number;
  expectedAmount: number;
  countedAmount: number;
  differenceAmount: number;
  notes?: string | null;
  closedAt?: string;
}

function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function openThermalPrintWindow(title: string, bodyHtml: string): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return false;
  }
  const win = window.open('', '_blank', 'width=360,height=640');
  if (!win) return false;

  win.document.open();
  win.document.write(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: 80mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body {
      width: 76mm;
      margin: 0 auto;
      padding: 6px 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      line-height: 1.35;
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .big { font-size: 15px; font-weight: 700; }
    .muted { font-size: 11px; color: #333; }
    .sep { border-top: 1px dashed #000; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
    .item-name { flex: 1; word-break: break-word; }
    .right { text-align: right; white-space: nowrap; }
    .sig { margin-top: 26px; border-top: 1px solid #000; padding-top: 4px; text-align: center; font-size: 11px; }
    @media print {
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  ${bodyHtml}
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 150);
    };
  </script>
</body>
</html>`);
  win.document.close();
  return true;
}

export function printThermalReceipt(receipt: PrintableReceipt, storeName = BRAND_NAME): boolean {
  const dateStr = new Date(receipt.createdAt || Date.now()).toLocaleString('es-CL');
  const rowsHtml = receipt.items
    .map(
      (it) => `
      <div class="row">
        <span class="item-name">${escapeHtml(it.quantity)}x ${escapeHtml(it.productName)}</span>
        <span class="right bold">${escapeHtml(formatCLP(it.lineTotal))}</span>
      </div>`,
    )
    .join('');

  const body = `
    <div class="center bold big">${escapeHtml(storeName)}</div>
    <div class="center muted">Comprobante de Venta · 80mm</div>
    <div class="center muted">Folio: ${escapeHtml(receipt.receiptNumber)}</div>
    <div class="center muted">${escapeHtml(dateStr)}</div>
    ${
      receipt.offlinePending
        ? '<div class="center bold" style="margin-top:4px;">[PENDIENTE DE SINCRONIZACION OFFLINE]</div>'
        : ''
    }
    <div class="sep"></div>
    ${rowsHtml}
    <div class="sep"></div>
    <div class="row"><span>Neto</span><span class="right">${escapeHtml(formatCLP(receipt.subtotalAmount))}</span></div>
    <div class="row"><span>IVA (19%)</span><span class="right">${escapeHtml(formatCLP(receipt.taxAmount))}</span></div>
    ${
      (receipt.discountAmount ?? 0) > 0
        ? `<div class="row"><span>Descuento</span><span class="right">-${escapeHtml(formatCLP(receipt.discountAmount!))}</span></div>`
        : ''
    }
    <div class="row big" style="margin-top:4px;"><span>TOTAL</span><span class="right">${escapeHtml(formatCLP(receipt.totalAmount))}</span></div>
    ${
      receipt.changeAmount > 0
        ? `<div class="row bold"><span>Vuelto</span><span class="right">${escapeHtml(formatCLP(receipt.changeAmount))}</span></div>`
        : ''
    }
    <div class="sep"></div>
    <div class="center muted">Gracias por su compra</div>
  `;

  return openThermalPrintWindow(`Boleta ${receipt.receiptNumber}`, body);
}

export function printThermalZReport(report: PrintableZReport, storeName = BRAND_NAME): boolean {
  const dateStr = new Date(report.closedAt || Date.now()).toLocaleString('es-CL');
  const body = `
    <div class="center bold big">${escapeHtml(storeName)}</div>
    <div class="center bold">REPORTE Z · CIERRE DE CAJA</div>
    <div class="center muted">${escapeHtml(dateStr)}</div>
    <div class="sep"></div>
    <div class="row"><span>Fondo Inicial</span><span class="right">${escapeHtml(formatCLP(report.openingAmount))}</span></div>
    <div class="row"><span>Ventas Realizadas</span><span class="right">${escapeHtml(report.salesCount)}</span></div>
    <div class="row bold"><span>Total Vendido</span><span class="right">${escapeHtml(formatCLP(report.salesTotal))}</span></div>
    <div class="sep"></div>
    <div class="row"><span>Ventas Efectivo</span><span class="right">${escapeHtml(formatCLP(report.cashSalesTotal))}</span></div>
    ${
      (report.cashInTotal ?? 0) > 0
        ? `<div class="row"><span>Aportes Gaveta (+)</span><span class="right">${escapeHtml(formatCLP(report.cashInTotal!))}</span></div>`
        : ''
    }
    ${
      (report.cashOutTotal ?? 0) > 0
        ? `<div class="row"><span>Retiros/Gastos (-)</span><span class="right">-${escapeHtml(formatCLP(report.cashOutTotal!))}</span></div>`
        : ''
    }
    <div class="row bold"><span>Efectivo Esperado</span><span class="right">${escapeHtml(formatCLP(report.expectedAmount))}</span></div>
    <div class="row bold"><span>Efectivo Contado</span><span class="right">${escapeHtml(formatCLP(report.countedAmount))}</span></div>
    <div class="row big"><span>Dif. Efectivo</span><span class="right">${escapeHtml(formatCLP(report.differenceAmount))}</span></div>
    <div class="sep"></div>
    <div class="row"><span>Tarjetas POS</span><span class="right">${escapeHtml(formatCLP(report.cardSalesTotal))}</span></div>
    <div class="row"><span>Lote Tarjetas</span><span class="right">${escapeHtml(formatCLP(report.cardCountedAmount ?? report.cardSalesTotal))}</span></div>
    <div class="row"><span>Transferencias</span><span class="right">${escapeHtml(formatCLP(report.transferSalesTotal))}</span></div>
    ${report.notes ? `<div class="sep"></div><div class="muted">Notas: ${escapeHtml(report.notes)}</div>` : ''}
    <div class="sig">Firma Cajero / Supervisor</div>
  `;

  return openThermalPrintWindow(`Reporte Z ${dateStr}`, body);
}
