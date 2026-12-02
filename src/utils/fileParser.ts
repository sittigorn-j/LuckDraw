import * as XLSX from 'xlsx';
import type { ParsedSheetData, WinnerRecord } from '../types/raffle';

function decodeCsvBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  // Check UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  // Check UTF-16LE / BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }

  // Try strict UTF-8 first; if invalid sequences exist, fall back to Windows-874 (Thai ANSI CSV)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('windows-874').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

export async function parseSpreadsheetFile(
  file: File,
  requestedSheet?: string
): Promise<{ workbook: XLSX.WorkBook; parsed: ParsedSheetData }> {
  const buffer = await file.arrayBuffer();
  const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';

  let workbook: XLSX.WorkBook;
  if (isCsv) {
    const csvText = decodeCsvBuffer(buffer);
    workbook = XLSX.read(csvText, { type: 'string', raw: false });
  } else {
    workbook = XLSX.read(buffer, { type: 'array', raw: false });
  }

  const sheetNames = workbook.SheetNames;
  if (!sheetNames || sheetNames.length === 0) {
    throw new Error('ไม่พบชีตข้อมูลในไฟล์นี้');
  }

  const activeSheet =
    requestedSheet && sheetNames.includes(requestedSheet) ? requestedSheet : sheetNames[0];

  const rawRows = extractRowsFromWorkbook(workbook, activeSheet);

  return {
    workbook,
    parsed: {
      fileName: file.name,
      sheetNames,
      activeSheet,
      rawRows,
    },
  };
}

export function extractRowsFromWorkbook(workbook: XLSX.WorkBook, sheetName: string): string[][] {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  return matrix
    .map((row) => row.map((cell) => String(cell ?? '').trim()))
    .filter((row) => row.some((cell) => cell.length > 0));
}

export function detectBestColumns(
  rows: string[][],
  hasHeader: boolean
): { nameCol: number; detailCol: number | null; detailCol2: number | null } {
  if (rows.length === 0) return { nameCol: 0, detailCol: null, detailCol2: null };

  const headers = hasHeader ? rows[0] : [];
  const colCount = Math.max(...rows.slice(0, 10).map((r) => r.length), 1);

  let nameCol = -1;
  let detailCol: number | null = null;
  let detailCol2: number | null = null;

  if (hasHeader) {
    const nameKeywords = ['ชื่อ', 'name', 'fullname', 'full_name', 'ผู้เข้าร่วม', 'พนักงาน', 'ลูกค้', 'รายชื่อ'];
    const detailKeywords = ['แผนก', 'department', 'dept', 'รหัส', 'id', 'code', 'ทีม', 'team', 'เบอร์', 'phone', 'email', 'ตำแหน่ง', 'สาขา'];

    headers.forEach((h, idx) => {
      const lower = h.toLowerCase();
      if (nameCol === -1 && nameKeywords.some((kw) => lower.includes(kw))) {
        nameCol = idx;
      } else if (detailKeywords.some((kw) => lower.includes(kw))) {
        if (detailCol === null) {
          detailCol = idx;
        } else if (detailCol2 === null) {
          detailCol2 = idx;
        }
      }
    });
  }

  if (nameCol === -1) {
    // Pick first column with mostly non-numeric text
    const sampleRows = rows.slice(hasHeader ? 1 : 0, 12);
    for (let c = 0; c < colCount; c++) {
      const values = sampleRows.map((r) => r[c] || '').filter(Boolean);
      const hasLetters = values.some((v) => /[a-zA-Zก-๙]/.test(v));
      if (hasLetters) {
        nameCol = c;
        break;
      }
    }
    if (nameCol === -1) nameCol = 0;
  }

  if (colCount > 1) {
    for (let c = 0; c < colCount; c++) {
      if (c === nameCol || c === detailCol || c === detailCol2) continue;
      const hasAnyValue = rows.slice(hasHeader ? 1 : 0, 10).some((r) => Boolean(r[c]));
      if (hasAnyValue) {
        if (detailCol === null) {
          detailCol = c;
        } else if (detailCol2 === null) {
          detailCol2 = c;
          break;
        }
      }
    }
  }

  return { nameCol, detailCol, detailCol2 };
}

export function downloadSampleTemplate(format: 'xlsx' | 'csv') {
  const sampleRows = [
    ['ชื่อ-นามสกุล', 'แผนก / ทีม', 'รหัสอ้างอิง'],
    ['กฤตเมธ วงศ์สุวรรณ', 'วิศวกรรมซอฟต์แวร์', 'EMP-101'],
    ['พิมพ์ชนก รัตนไพศาล', 'การตลาดดิจิทัล', 'EMP-102'],
    ['ธนากร เจริญสุข', 'ฝ่ายขายองค์กร', 'EMP-103'],
    ['ณัฐณิชา พงษ์พิพัฒน์', 'ออกแบบผลิตภัณฑ์', 'EMP-104'],
    ['ศุภณัฐ อินทรกำแหง', 'บัญชีและการเงิน', 'EMP-105'],
    ['วริศรา สิริวัฒนากูล', 'ทรัพยากรบุคคล', 'EMP-106'],
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(sampleRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'รายชื่อผู้ร่วมลุ้น');

  if (format === 'xlsx') {
    XLSX.writeFile(workbook, 'sample-raffle-list.xlsx');
  } else {
    const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, 'sample-raffle-list.csv');
  }
}

export function exportWinnersReport(winners: WinnerRecord[], format: 'xlsx' | 'csv') {
  const rows = [
    ['ลำดับการสุ่ม', 'ชื่อผู้โชคดี', 'ข้อมูลเสริม 1', 'ข้อมูลเสริม 2', 'ของรางวัล', 'สถานะ', 'เวลาที่สุ่ม'],
    ...winners.map((w) => [
      w.drawNumber,
      w.participantName,
      w.participantDetail || '-',
      w.participantDetail2 || '-',
      w.prizeName,
      w.status === 'confirmed' ? 'ยืนยันรับรางวัล' : 'สละสิทธิ์',
      new Date(w.drawnAt).toLocaleString('th-TH'),
    ]),
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'ผลผู้โชคดี');

  const dateTag = new Date().toISOString().slice(0, 10);
  if (format === 'xlsx') {
    XLSX.writeFile(workbook, `lucky-draw-winners-${dateTag}.xlsx`);
  } else {
    const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, `lucky-draw-winners-${dateTag}.csv`);
  }
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
