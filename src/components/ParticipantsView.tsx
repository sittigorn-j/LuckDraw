import React, { useMemo, useState } from 'react';
import { Plus, Search, Trash2, Upload, UserX, RotateCcw } from 'lucide-react';
import type { Participant } from '../types/raffle';

interface ParticipantsViewProps {
  participants: Participant[];
  onAddSingle: (name: string, detail?: string, detail2?: string) => void;
  onRemoveParticipant: (id: string) => void;
  onClearAll: () => void;
  onResetStatuses: () => void;
  onOpenImport: () => void;
  onLoadSample: () => void;
}

type FilterMode = 'all' | 'eligible' | 'won';

export const ParticipantsView: React.FC<ParticipantsViewProps> = ({
  participants,
  onAddSingle,
  onRemoveParticipant,
  onClearAll,
  onResetStatuses,
  onOpenImport,
  onLoadSample,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [newName, setNewName] = useState('');
  const [newDetail, setNewDetail] = useState('');
  const [newDetail2, setNewDetail2] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const stats = useMemo(() => {
    const won = participants.filter((p) => p.wonCount > 0 || p.isForfeited).length;
    return {
      total: participants.length,
      won,
      eligible: participants.length - won,
    };
  }, [participants]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return participants.filter((p) => {
      if (filter === 'eligible' && (p.wonCount > 0 || p.isForfeited)) return false;
      if (filter === 'won' && p.wonCount === 0 && !p.isForfeited) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.detail && p.detail.toLowerCase().includes(q)) ||
        (p.detail2 && p.detail2.toLowerCase().includes(q))
      );
    });
  }, [participants, filter, search]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onAddSingle(trimmed, newDetail.trim() || undefined, newDetail2.trim() || undefined);
    setNewName('');
    setNewDetail('');
    setNewDetail2('');
  };

  return (
    <div className="space-y-6">
      {/* Header Summary + Primary Import Action */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            รายชื่อผู้ร่วมลุ้นรางวัล
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500 tabular-nums dark:text-slate-400">
            <span>ทั้งหมด {stats.total.toLocaleString()} คน</span>
            <span aria-hidden="true">·</span>
            <span>รอสุ่ม {stats.eligible.toLocaleString()} คน</span>
            <span aria-hidden="true">·</span>
            <span>ออกรางวัลแล้ว {stats.won.toLocaleString()} คน</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {stats.won > 0 && (
            <button
              type="button"
              onClick={onResetStatuses}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-200 dark:hover:border-slate-600 dark:hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
              คืนสิทธิ์ทุกคน
            </button>
          )}
          {participants.length > 0 && (
            confirmClear ? (
              <div className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-50 px-3 py-1.5 text-xs dark:bg-rose-500/10">
                <span className="text-rose-700 dark:text-rose-200">ลบรายชื่อทั้งหมด?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="font-semibold text-rose-600 hover:underline whitespace-nowrap shrink-0 dark:text-rose-400"
                >
                  ยืนยันลบ
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-400 dark:hover:text-white"
                >
                  ยกเลิก
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-600 whitespace-nowrap shrink-0 transition-colors hover:border-rose-500/50 hover:text-rose-600 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-300 dark:hover:text-rose-300"
              >
                <UserX className="h-4 w-4" />
                ล้างรายชื่อ
              </button>
            )
          )}
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400"
          >
            <Upload className="h-4 w-4" />
            นำเข้า Excel / CSV
          </button>
        </div>
      </div>

      {/* Quick Add Single Participant */}
      <form
        onSubmit={handleAddSubmit}
        className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-end dark:border-slate-800 dark:bg-[#131924] dark:shadow-none"
      >
        <div className="flex-1">
          <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
            เพิ่มรายชื่อทีละคน
          </label>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="ชื่อ-นามสกุล หรือชื่อผู้ร่วมลุ้น"
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
          />
        </div>
        <div className="flex-1">
          <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
            ข้อมูลเสริม 1 (ไม่บังคับ)
          </label>
          <input
            type="text"
            value={newDetail}
            onChange={(e) => setNewDetail(e.target.value)}
            placeholder="เช่น ฝ่ายการตลาด"
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
          />
        </div>
        <div className="flex-1">
          <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
            ข้อมูลเสริม 2 (ไม่บังคับ)
          </label>
          <input
            type="text"
            value={newDetail2}
            onChange={(e) => setNewDetail2(e.target.value)}
            placeholder="เช่น EMP-205"
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
          />
        </div>
        <button
          type="submit"
          disabled={!newName.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-900 px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
        >
          <Plus className="h-4 w-4" />
          เพิ่มรายชื่อ
        </button>
      </form>

      {/* Filter & Search Bar */}
      {participants.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#131924]">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  filter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white dark:shadow-none'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                ทั้งหมด ({stats.total})
              </button>
              <button
                type="button"
                onClick={() => setFilter('eligible')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  filter === 'eligible'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white dark:shadow-none'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                รอสุ่ม ({stats.eligible})
              </button>
              <button
                type="button"
                onClick={() => setFilter('won')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  filter === 'won'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white dark:shadow-none'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                ได้รับรางวัลแล้ว ({stats.won})
              </button>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาชื่อ หรือแผนก..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none dark:border-slate-800 dark:bg-[#131924] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
              />
            </div>
          </div>

          {/* Data Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#131924] dark:shadow-none">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-[#0B0F17]/60 dark:text-slate-400">
                  <tr>
                    <th className="w-16 px-4 py-3 font-medium">#</th>
                    <th className="px-4 py-3 font-medium">ชื่อผู้ร่วมลุ้น</th>
                    <th className="px-4 py-3 font-medium">ข้อมูลเสริม 1</th>
                    <th className="px-4 py-3 font-medium">ข้อมูลเสริม 2</th>
                    <th className="px-4 py-3 font-medium">สถานะ</th>
                    <th className="w-20 px-4 py-3 text-right font-medium">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {filteredList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                        ไม่พบรายชื่อที่ตรงกับเงื่อนไขการค้นหา
                      </td>
                    </tr>
                  ) : (
                    filteredList.map((person, index) => (
                      <tr key={person.id} className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-400 tabular-nums dark:text-slate-500">
                          {index + 1}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">{person.name}</td>
                        <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{person.detail || '-'}</td>
                        <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{person.detail2 || '-'}</td>
                        <td className="px-4 py-2.5 text-xs">
                          {person.isForfeited ? (
                            <span className="text-rose-600 dark:text-rose-400">สละสิทธิ์</span>
                          ) : person.wonCount > 0 ? (
                            <span className="text-amber-600 tabular-nums dark:text-amber-400">
                              ได้รางวัลแล้ว ({person.wonCount} ครั้ง)
                            </span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">มีสิทธิ์ลุ้น</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onRemoveParticipant(person.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-500 dark:text-slate-500 dark:hover:text-rose-400"
                            aria-label={`ลบ ${person.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Empty State */
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-14 text-center dark:border-slate-800 dark:bg-[#131924]/50">
          <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            ยังไม่มีรายชื่อผู้ร่วมลุ้นรางวัล
          </p>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            นำเข้าจากไฟล์ Excel / CSV หรือกดเพิ่มรายชื่อด้านบนเพื่อเริ่มต้น
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 hover:bg-amber-400"
            >
              <Upload className="h-4 w-4" />
              อัปโหลด Excel / CSV
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 hover:border-slate-400 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:border-slate-500"
            >
              โหลดรายชื่อตัวอย่าง (24 คน)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
