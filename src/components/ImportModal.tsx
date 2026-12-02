import React, { useMemo, useRef, useState } from 'react';
import type * as XLSX from 'xlsx';
import {
  Download,
  FileSpreadsheet,
  ClipboardPaste,
  Upload,
  X,
  AlertCircle,
  Check,
} from 'lucide-react';
import type { ParsedSheetData, Participant } from '../types/raffle';
import {
  detectBestColumns,
  downloadSampleTemplate,
  extractRowsFromWorkbook,
  parseSpreadsheetFile,
} from '../utils/fileParser';
import { createSampleParticipants } from '../data/sampleData';

interface ImportModalProps {
  isOpen: boolean;
  existingCount: number;
  onClose: () => void;
  onImport: (participants: Participant[], mode: 'replace' | 'append') => void;
}

type InputTab = 'file' | 'paste';

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  existingCount,
  onClose,
  onImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [inputTab, setInputTab] = useState<InputTab>('file');
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [workbookRef, setWorkbookRef] = useState<XLSX.WorkBook | null>(null);
  const [parsedSheet, setParsedSheet] = useState<ParsedSheetData | null>(null);

  const [hasHeader, setHasHeader] = useState(true);
  const [nameCol, setNameCol] = useState(0);
  const [detailCol, setDetailCol] = useState<number | null>(1);
  const [detailCol2, setDetailCol2] = useState<number | null>(2);
  const [deduplicate, setDeduplicate] = useState(true);
  const [importMode, setImportMode] = useState<'replace' | 'append'>(
    existingCount > 0 ? 'append' : 'replace'
  );

  const [pasteText, setPasteText] = useState('');

  const handleFile = async (file: File) => {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const { workbook, parsed } = await parseSpreadsheetFile(file);
      if (parsed.rawRows.length === 0) {
        throw new Error('ไม่พบข้อมูลรายชื่อในไฟล์ที่เลือก');
      }
      setWorkbookRef(workbook);
      setParsedSheet(parsed);

      const detected = detectBestColumns(parsed.rawRows, true);
      setHasHeader(true);
      setNameCol(detected.nameCol);
      setDetailCol(detected.detailCol);
      setDetailCol2(detected.detailCol2);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถอ่านไฟล์ได้ กรุณาตรวจสอบว่าเป็นไฟล์ .xlsx, .xls หรือ .csv'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSheetChange = (sheetName: string) => {
    if (!workbookRef || !parsedSheet) return;
    const rawRows = extractRowsFromWorkbook(workbookRef, sheetName);
    setParsedSheet({
      ...parsedSheet,
      activeSheet: sheetName,
      rawRows,
    });
    const detected = detectBestColumns(rawRows, hasHeader);
    setNameCol(detected.nameCol);
    setDetailCol(detected.detailCol);
    setDetailCol2(detected.detailCol2);
  };

  const handleHeaderToggle = (checked: boolean) => {
    setHasHeader(checked);
    if (parsedSheet) {
      const detected = detectBestColumns(parsedSheet.rawRows, checked);
      setNameCol(detected.nameCol);
      setDetailCol(detected.detailCol);
      setDetailCol2(detected.detailCol2);
    }
  };

  const columnOptions = useMemo(() => {
    if (!parsedSheet || parsedSheet.rawRows.length === 0) return [];
    const maxCols = Math.max(...parsedSheet.rawRows.slice(0, 15).map((r) => r.length), 1);
    const firstRow = parsedSheet.rawRows[0] || [];
    return Array.from({ length: maxCols }, (_, idx) => ({
      index: idx,
      label:
        hasHeader && firstRow[idx]
          ? `${firstRow[idx]} (คอลัมน์ ${idx + 1})`
          : `คอลัมน์ ${idx + 1}`,
    }));
  }, [parsedSheet, hasHeader]);

  const mappedFileEntries = useMemo(() => {
    if (!parsedSheet) return { items: [], duplicateCount: 0 };
    const dataRows = hasHeader ? parsedSheet.rawRows.slice(1) : parsedSheet.rawRows;
    const seen = new Set<string>();
    const items: Array<{ name: string; detail?: string; detail2?: string }> = [];
    let duplicateCount = 0;

    for (const row of dataRows) {
      const rawName = (row[nameCol] || '').trim();
      if (!rawName) continue;
      const rawDetail1 =
        detailCol !== null && detailCol !== nameCol ? (row[detailCol] || '').trim() : '';
      const rawDetail2 =
        detailCol2 !== null && detailCol2 !== nameCol && detailCol2 !== detailCol
          ? (row[detailCol2] || '').trim()
          : '';

      const key = `${rawName.toLowerCase()}||${rawDetail1.toLowerCase()}||${rawDetail2.toLowerCase()}`;
      if (deduplicate && seen.has(key)) {
        duplicateCount++;
        continue;
      }
      seen.add(key);
      items.push({
        name: rawName,
        detail: rawDetail1 || undefined,
        detail2: rawDetail2 || undefined,
      });
    }
    return { items, duplicateCount };
  }, [parsedSheet, hasHeader, nameCol, detailCol, detailCol2, deduplicate]);

  const mappedPasteEntries = useMemo(() => {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const seen = new Set<string>();
    const items: Array<{ name: string; detail?: string; detail2?: string }> = [];
    let duplicateCount = 0;

    for (const line of lines) {
      const parts = line.includes('\t')
        ? line.split('\t')
        : line.includes(',')
          ? line.split(',')
          : [line];
      const name = (parts[0] || '').trim();
      if (!name) continue;
      const detail = (parts[1] || '').trim();
      const detail2 = parts.slice(2).map((p) => p.trim()).filter(Boolean).join(', ');
      const key = `${name.toLowerCase()}||${detail.toLowerCase()}||${detail2.toLowerCase()}`;
      if (deduplicate && seen.has(key)) {
        duplicateCount++;
        continue;
      }
      seen.add(key);
      items.push({
        name,
        detail: detail || undefined,
        detail2: detail2 || undefined,
      });
    }
    return { items, duplicateCount };
  }, [pasteText, deduplicate]);

  const activeItems = inputTab === 'file' ? mappedFileEntries : mappedPasteEntries;

  const handleConfirmImport = () => {
    if (activeItems.items.length === 0) return;
    const now = Date.now();
    const participants: Participant[] = activeItems.items.map((entry, idx) => ({
      id: `p-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      name: entry.name,
      detail: entry.detail,
      detail2: entry.detail2,
      wonCount: 0,
      addedAt: now + idx,
    }));
    onImport(participants, importMode);
    onClose();
  };

  const handleLoadSample = () => {
    onImport(createSampleParticipants(), existingCount > 0 ? importMode : 'replace');
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm dark:bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-[#131924] dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 id="import-modal-title" className="text-lg font-semibold text-slate-900 dark:text-white">
              นำเข้ารายชื่อผู้ร่วมลุ้นรางวัล
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              รองรับไฟล์ Excel (.xlsx, .xls), CSV (ภาษาไทย UTF-8 / TIS-620) หรือวางรายชื่อโดยตรง
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-amber-400 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="ปิดหน้าต่างนำเข้า"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Segmented Input Mode + Sample Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0B0F17]">
              <button
                type="button"
                onClick={() => setInputTab('file')}
                className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                  inputTab === 'file'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <FileSpreadsheet className="h-4 w-4" />
                อัปโหลด Excel / CSV
              </button>
              <button
                type="button"
                onClick={() => setInputTab('paste')}
                className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                  inputTab === 'paste'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <ClipboardPaste className="h-4 w-4" />
                วางรายชื่อด่วน
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => downloadSampleTemplate('xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-400 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                ตัวอย่าง .xlsx
              </button>
              <button
                type="button"
                onClick={() => downloadSampleTemplate('csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-400 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                ตัวอย่าง .csv
              </button>
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 font-medium text-amber-700 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
              >
                ใช้ชุดตัวอย่าง 24 คน
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-3 rounded-lg border border-rose-500/40 bg-rose-50 p-3.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {inputTab === 'file' ? (
            <div className="space-y-4">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center transition-colors ${
                  isDragging
                    ? 'border-amber-500 bg-amber-50 dark:border-amber-400 dark:bg-amber-500/10'
                    : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0B0F17]/70 dark:hover:border-slate-500 dark:hover:bg-[#0B0F17]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFile(file);
                    e.target.value = '';
                  }}
                />
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-200 text-amber-600 dark:bg-slate-800 dark:text-amber-400">
                  <Upload className="h-6 w-6" />
                </div>
                {isLoading ? (
                  <p className="text-sm font-medium text-amber-600 dark:text-amber-300">กำลังประมวลผลไฟล์...</p>
                ) : parsedSheet ? (
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                      อัปโหลดแล้ว: {parsedSheet.fileName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      คลิกหรือลากไฟล์ใหม่มาวางเพื่อเปลี่ยนไฟล์
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                      ลากไฟล์ Excel หรือ CSV มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      รองรับ .xlsx, .xls, .csv (ทำงานบนเบราว์เซอร์ 100% ข้อมูลไม่ถูกส่งออกนอกเครื่อง)
                    </p>
                  </div>
                )}
              </div>

              {/* Column Mapping & Sheet Selection */}
              {parsedSheet && (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#0B0F17]">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {parsedSheet.sheetNames.length > 1 && (
                      <div className="sm:col-span-2">
                        <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                          เลือกชีต (Sheet)
                        </label>
                        <select
                          value={parsedSheet.activeSheet}
                          onChange={(e) => handleSheetChange(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#131924] dark:text-white dark:focus:border-amber-400"
                        >
                          {parsedSheet.sheetNames.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                        คอลัมน์ชื่อผู้ร่วมลุ้น *
                      </label>
                      <select
                        value={nameCol}
                        onChange={(e) => {
                          const nextName = Number(e.target.value);
                          setNameCol(nextName);
                          if (detailCol === nextName) setDetailCol(null);
                          if (detailCol2 === nextName) setDetailCol2(null);
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#131924] dark:text-white dark:focus:border-amber-400"
                      >
                        {columnOptions.map((col) => (
                          <option key={col.index} value={col.index}>
                            {col.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                        คอลัมน์ข้อมูลเสริม 1 (แผนก / ทีม)
                      </label>
                      <select
                        value={detailCol === null ? '' : String(detailCol)}
                        onChange={(e) => {
                          const nextVal = e.target.value === '' ? null : Number(e.target.value);
                          setDetailCol(nextVal);
                          if (nextVal !== null && nextVal === detailCol2) {
                            setDetailCol2(null);
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#131924] dark:text-white dark:focus:border-amber-400"
                      >
                        <option value="">ไม่ใช้ข้อมูลเสริม 1</option>
                        {columnOptions
                          .filter((col) => col.index !== nameCol)
                          .map((col) => (
                            <option key={col.index} value={col.index}>
                              {col.label}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                        คอลัมน์ข้อมูลเสริม 2 (รหัส / เบอร์ / สาขา)
                      </label>
                      <select
                        value={detailCol2 === null ? '' : String(detailCol2)}
                        onChange={(e) =>
                          setDetailCol2(e.target.value === '' ? null : Number(e.target.value))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#131924] dark:text-white dark:focus:border-amber-400"
                      >
                        <option value="">ไม่ใช้ข้อมูลเสริม 2</option>
                        {columnOptions
                          .filter((col) => col.index !== nameCol && col.index !== detailCol)
                          .map((col) => (
                            <option key={col.index} value={col.index}>
                              {col.label}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-6 border-t border-slate-200 pt-3 text-sm dark:border-slate-800/80">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={hasHeader}
                        onChange={(e) => handleHeaderToggle(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 bg-white accent-amber-500 dark:border-slate-600 dark:bg-slate-800"
                      />
                      แถวแรกเป็นหัวตาราง
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={deduplicate}
                        onChange={(e) => setDeduplicate(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 bg-white accent-amber-500 dark:border-slate-600 dark:bg-slate-800"
                      />
                      ตัดรายชื่อซ้ำออกอัตโนมัติ
                    </label>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                วางรายชื่อ (1 บรรทัดต่อ 1 คน — คั่นคอลัมน์ด้วยเครื่องหมายจุลภาค , หรือคัดลอกจาก Excel มาวางได้เลย)
              </label>
              <textarea
                rows={7}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`กฤตเมธ วงศ์สุวรรณ, ฝ่ายพัฒนาซอฟต์แวร์, EMP-101\nพิมพ์ชนก รัตนไพศาล, การตลาด, EMP-102\nธนากร เจริญสุข, ฝ่ายขาย, EMP-103`}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-amber-400"
              />
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={deduplicate}
                  onChange={(e) => setDeduplicate(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 bg-white accent-amber-500 dark:border-slate-600 dark:bg-slate-800"
                />
                ตัดรายชื่อซ้ำออกอัตโนมัติ
              </label>
            </div>
          )}

          {/* Live Preview */}
          {activeItems.items.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  ตัวอย่างข้อมูลที่จะนำเข้า (<span className="tabular-nums text-amber-600 dark:text-amber-400">{activeItems.items.length}</span> รายการ)
                </span>
                {activeItems.duplicateCount > 0 && (
                  <span className="tabular-nums text-slate-500 dark:text-slate-400">
                    ตัดรายชื่อซ้ำออกแล้ว {activeItems.duplicateCount} รายการ
                  </span>
                )}
              </div>

              <div className="overflow-x-auto overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B0F17]">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                    <tr>
                      <th className="w-14 px-3 py-2 font-medium">#</th>
                      <th className="px-3 py-2 font-medium">ชื่อผู้ร่วมลุ้น</th>
                      <th className="px-3 py-2 font-medium">ข้อมูลเสริม 1</th>
                      <th className="px-3 py-2 font-medium">ข้อมูลเสริม 2</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                    {activeItems.items.slice(0, 6).map((item, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-mono text-xs text-slate-400 tabular-nums dark:text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{item.name}</td>
                        <td className="px-3 py-2 text-slate-500 dark:text-slate-400">{item.detail || '-'}</td>
                        <td className="px-3 py-2 text-slate-500 dark:text-slate-400">{item.detail2 || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {activeItems.items.length > 6 && (
                  <div className="border-t border-slate-200 px-3 py-2 text-center text-xs text-slate-500 dark:border-slate-800/60 dark:text-slate-400">
                    และอีก <span className="tabular-nums">{activeItems.items.length - 6}</span> รายชื่อ...
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Import Mode */}
          {existingCount > 0 && activeItems.items.length > 0 && (
            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-[#0B0F17]">
              <span className="text-slate-500 dark:text-slate-400">รูปแบบการนำเข้า:</span>
              <label className="inline-flex cursor-pointer items-center gap-2 text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  name="import-mode"
                  checked={importMode === 'append'}
                  onChange={() => setImportMode('append')}
                  className="accent-amber-500"
                />
                เพิ่มต่อจากรายชื่อเดิม ({existingCount} คน)
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  name="import-mode"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                  className="accent-amber-500"
                />
                แทนที่รายชื่อเดิมทั้งหมด
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-4 dark:border-slate-800 dark:bg-[#0F141E]">
          <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {activeItems.items.length > 0
              ? `พร้อมนำเข้า ${activeItems.items.length} รายชื่อ`
              : 'ยังไม่มีรายชื่อที่เลือก'}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={activeItems.items.length === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Check className="h-4 w-4" />
              ยืนยันนำเข้า ({activeItems.items.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
