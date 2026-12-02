import React, { useState } from 'react';
import { Award, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Prize } from '../types/raffle';

interface PrizesViewProps {
  prizes: Prize[];
  selectedPrizeId: string | null;
  onSelectPrizeAndGoStage: (id: string) => void;
  onAddPrize: (name: string, quantity: number, description?: string) => void;
  onRemovePrize: (id: string) => void;
  onResetPrizeQuantities: () => void;
}

export const PrizesView: React.FC<PrizesViewProps> = ({
  prizes,
  selectedPrizeId,
  onSelectPrizeAndGoStage,
  onAddPrize,
  onRemovePrize,
  onResetPrizeQuantities,
}) => {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [description, setDescription] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onAddPrize(trimmed, Math.max(1, quantity), description.trim() || undefined);
    setName('');
    setQuantity(1);
    setDescription('');
  };

  const totalRemaining = prizes.reduce((sum, p) => sum + p.remainingQuantity, 0);
  const totalOverall = prizes.reduce((sum, p) => sum + p.totalQuantity, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">รายการของรางวัล</h2>
          <p className="mt-1 text-sm text-slate-400 tabular-nums">
            ทั้งหมด {prizes.length} รายการ · คงเหลือ {totalRemaining}/{totalOverall} รางวัล
          </p>
        </div>

        {prizes.length > 0 && totalRemaining < totalOverall && (
          <button
            type="button"
            onClick={onResetPrizeQuantities}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131924] px-3.5 py-2 text-sm font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:border-slate-600 hover:text-white"
          >
            <RotateCcw className="h-4 w-4" />
            รีเซ็ตจำนวนรางวัลคงเหลือ
          </button>
        )}
      </div>

      {/* Add New Prize Form */}
      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-[#131924] p-4 sm:grid-cols-12 sm:items-end"
      >
        <div className="sm:col-span-5">
          <label className="mb-1.5 block text-xs font-medium text-slate-400">
            ชื่อของรางวัล *
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="เช่น รางวัลที่ 1 · iPad Air"
            className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-xs font-medium text-slate-400">
            จำนวน (ชิ้น)
          </label>
          <input
            type="number"
            min={1}
            max={999}
            value={quantity}
            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
            className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-amber-400 focus:outline-none"
          />
        </div>
        <div className="sm:col-span-3">
          <label className="mb-1.5 block text-xs font-medium text-slate-400">
            คำอธิบายเพิ่มเติม (ไม่บังคับ)
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="เช่น สนับสนุนโดยฝ่ายบริหาร"
            className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={!name.trim()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
            เพิ่มรางวัล
          </button>
        </div>
      </form>

      {/* Prize Cards Grid */}
      {prizes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-[#131924]/50 px-6 py-12 text-center">
          <Award className="mx-auto h-10 w-10 text-slate-600" />
          <p className="mt-3 font-display text-lg font-semibold text-white">
            ยังไม่มีรายการของรางวัลที่กำหนดไว้
          </p>
          <p className="mt-1 text-sm text-slate-400">
            คุณสามารถเพิ่มรายการของรางวัลด้านบน หรือจับฉลากในโหมดรางวัลทั่วไปได้ทันที
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {prizes.map((prize) => {
            const isSelected = selectedPrizeId === prize.id;
            const depleted = prize.remainingQuantity === 0;
            return (
              <div
                key={prize.id}
                className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
                  isSelected
                    ? 'border-amber-400/70 bg-[#131924]'
                    : 'border-slate-800 bg-[#131924]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-display text-lg font-semibold text-white">
                      {prize.name}
                    </h3>
                    <button
                      type="button"
                      onClick={() => onRemovePrize(prize.id)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-rose-500/10 hover:text-rose-400"
                      aria-label={`ลบ ${prize.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {prize.description && (
                    <p className="mt-1 text-sm text-slate-400">{prize.description}</p>
                  )}

                  <div className="mt-4 flex items-center justify-between text-xs tabular-nums">
                    <span className={depleted ? 'text-slate-500' : 'text-emerald-400'}>
                      {depleted
                        ? 'แจกครบแล้ว'
                        : `คงเหลือ ${prize.remainingQuantity} จาก ${prize.totalQuantity} รางวัล`}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all ${
                        depleted ? 'bg-slate-600' : 'bg-amber-400'
                      }`}
                      style={{
                        width: `${Math.round(
                          (prize.remainingQuantity / Math.max(1, prize.totalQuantity)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="mt-5 border-t border-slate-800 pt-3.5">
                  <button
                    type="button"
                    disabled={depleted}
                    onClick={() => onSelectPrizeAndGoStage(prize.id)}
                    className={`w-full rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isSelected && !depleted
                        ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                        : 'border border-slate-700 bg-[#0B0F17] text-slate-200 hover:border-amber-400/50 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-40'
                    }`}
                  >
                    {depleted
                      ? 'ครบจำนวนแล้ว'
                      : isSelected
                        ? 'กำลังเลือกรางวัลนี้ · ไปที่เวที'
                        : 'เลือกรางวัลนี้ไปสุ่มบนเวที'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
