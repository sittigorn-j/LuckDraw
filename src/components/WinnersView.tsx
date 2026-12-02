import React, { useState } from 'react';
import { Download, RotateCcw, Trophy, Trash2 } from 'lucide-react';
import type { WinnerRecord } from '../types/raffle';
import { exportWinnersReport } from '../utils/fileParser';

interface WinnersViewProps {
  winners: WinnerRecord[];
  onToggleForfeit: (recordId: string) => void;
  onClearHistory: () => void;
}

export const WinnersView: React.FC<WinnersViewProps> = ({
  winners,
  onToggleForfeit,
  onClearHistory,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  const confirmedCount = winners.filter((w) => w.status === 'confirmed').length;
  const forfeitedCount = winners.length - confirmedCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            บันทึกผลผู้โชคดี
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500 tabular-nums dark:text-slate-400">
            <span>ทั้งหมด {winners.length} รายการ</span>
            <span aria-hidden="true">·</span>
            <span>ยืนยันรับรางวัล {confirmedCount} คน</span>
            {forfeitedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>สละสิทธิ์ {forfeitedCount} คน</span>
              </>
            )}
          </div>
        </div>

        {winners.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5">
            {confirmClear ? (
              <div className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-50 px-3 py-1.5 text-xs dark:bg-rose-500/10">
                <span className="text-rose-700 dark:text-rose-200">ล้างประวัติผู้โชคดีทั้งหมด?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="font-semibold text-rose-600 hover:underline whitespace-nowrap shrink-0 dark:text-rose-400"
                >
                  ยืนยันล้าง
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
                <Trash2 className="h-4 w-4" />
                ล้างประวัติ
              </button>
            )}

            <button
              type="button"
              onClick={() => exportWinnersReport(winners, 'csv')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-200 dark:hover:border-slate-600 dark:hover:text-white"
            >
              <Download className="h-4 w-4" />
              ส่งออก CSV
            </button>
            <button
              type="button"
              onClick={() => exportWinnersReport(winners, 'xlsx')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400"
            >
              <Download className="h-4 w-4" />
              ส่งออก Excel (.xlsx)
            </button>
          </div>
        )}
      </div>

      {winners.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-14 text-center dark:border-slate-800 dark:bg-[#131924]/50">
          <Trophy className="mx-auto h-10 w-10 text-slate-400 dark:text-slate-600" />
          <p className="mt-3 font-display text-lg font-semibold text-slate-900 dark:text-white">
            ยังไม่มีบันทึกผลผู้โชคดี
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            เมื่อทำการจับฉลากบนเวที รายชื่อผู้โชคดีและของรางวัลจะถูกบันทึกไว้ที่นี่โดยอัตโนมัติ
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#131924] dark:shadow-none">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-[#0B0F17]/60 dark:text-slate-400">
                <tr>
                  <th className="w-20 px-4 py-3 font-medium">ลำดับ</th>
                  <th className="px-4 py-3 font-medium">ชื่อผู้โชคดี</th>
                  <th className="px-4 py-3 font-medium">ข้อมูลเสริม 1</th>
                  <th className="px-4 py-3 font-medium">ข้อมูลเสริม 2</th>
                  <th className="px-4 py-3 font-medium">ของรางวัล</th>
                  <th className="px-4 py-3 font-medium">เวลา</th>
                  <th className="px-4 py-3 font-medium">สถานะ</th>
                  <th className="px-4 py-3 text-right font-medium">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {winners.map((record) => {
                  const isForfeited = record.status === 'forfeited';
                  return (
                    <tr
                      key={record.id}
                      className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/30 ${
                        isForfeited ? 'opacity-60' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-xs text-amber-600 tabular-nums dark:text-amber-400">
                        #{record.drawNumber}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                        {record.participantName}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                        {record.participantDetail || '-'}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                        {record.participantDetail2 || '-'}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{record.prizeName}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        {new Date(record.drawnAt).toLocaleTimeString('th-TH', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {isForfeited ? (
                          <span className="text-rose-600 dark:text-rose-400">สละสิทธิ์</span>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400">ยืนยันรับรางวัล</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onToggleForfeit(record.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {isForfeited ? 'คืนสิทธิ์รับรางวัล' : 'สละสิทธิ์'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
