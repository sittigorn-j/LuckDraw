import React, { useRef, useState } from 'react';
import {
  Check,
  EyeOff,
  Image as ImageIcon,
  ImagePlus,
  Maximize,
  Minimize,
  PanelBottom,
  Pencil,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { BannerDisplayMode, EventBanner } from '../types/raffle';

interface StageBannerSlotProps {
  banners: EventBanner[];
  activeBannerId: string | null;
  isDrawing: boolean;
  onSelectBanner: (id: string | null) => void;
  onAddBanner: (banner: EventBanner) => void;
  onUpdateBanner: (id: string, patch: Partial<EventBanner>) => void;
  onDeleteBanner: (id: string) => void;
}

async function processBannerFile(file: File): Promise<string> {
  const readAsDataUrl = (f: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
      reader.readAsDataURL(f);
    });

  // Keep SVGs, GIFs, and already-compact files directly
  if (
    file.type === 'image/svg+xml' ||
    file.type === 'image/gif' ||
    file.size <= 350 * 1024
  ) {
    return readAsDataUrl(file);
  }

  // Downscale oversized images cleanly so localStorage stays fast and reliable
  const rawUrl = await readAsDataUrl(file);
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxWidth = 1600;
      let { width, height } = img;

      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      const isPng = file.type === 'image/png';
      const output = isPng
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/webp', 0.88);
      resolve(output);
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

export const StageBannerSlot: React.FC<StageBannerSlotProps> = ({
  banners,
  activeBannerId,
  isDrawing,
  onSelectBanner,
  onAddBanner,
  onUpdateBanner,
  onDeleteBanner,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isManagerOpen, setIsManagerOpen] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [uploadEventName, setUploadEventName] = useState('');
  const [uploadDisplayMode, setUploadDisplayMode] = useState<BannerDisplayMode>('banner');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeBanner = banners.find((b) => b.id === activeBannerId) || null;
  const activeDisplayMode: BannerDisplayMode = activeBanner?.displayMode ?? 'banner';
  const isBackgroundActive = Boolean(activeBanner && !imgError && activeDisplayMode === 'background');

  const cycleBgOpacity = (current = 55) => {
    const steps = [25, 45, 60, 75];
    const next = steps.find((s) => s > current) ?? steps[0];
    return next;
  };

  const handleFiles = async (file: File) => {
    setErrorMsg(null);
    if (!file.type.startsWith('image/')) {
      setErrorMsg('กรุณาเลือกไฟล์รูปภาพ (.png, .jpg, .webp, .svg)');
      return;
    }

    try {
      const dataUrl = await processBannerFile(file);
      const baseName = file.name.replace(/\.[^/.]+$/, '').trim() || 'กิจกรรมใหม่';
      const finalName = uploadEventName.trim() || baseName;

      const newBanner: EventBanner = {
        id: `banner-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: finalName,
        imageDataUrl: dataUrl,
        fitMode: 'cover',
        displayMode: uploadDisplayMode,
        bgOpacity: 55,
        addedAt: Date.now(),
      };
      onAddBanner(newBanner);
      setUploadEventName('');
      setImgError(false);
    } catch {
      setErrorMsg('ไม่สามารถประมวลผลรูปภาพนี้ได้ กรุณาลองไฟล์อื่น');
    }
  };

  return (
    <div className={isBackgroundActive ? 'static z-20 w-full' : 'relative z-10 w-full'}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFiles(file);
          e.target.value = '';
        }}
      />

      {errorMsg && (
        <div className="mx-6 mb-3 flex items-center justify-between rounded-lg border border-rose-500/40 bg-rose-50 px-3 py-2 text-xs text-rose-700 lg:mx-10 dark:bg-rose-500/10 dark:text-rose-200">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-500 hover:text-rose-700 dark:text-rose-300 dark:hover:text-white"
            aria-label="ปิดข้อความแจ้งเตือน"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {activeBanner && !imgError ? (
        isBackgroundActive ? (
          /* Full-Stage Background Mode Controls (Bottom-right floating toolbar, hidden during drawing) */
          !isDrawing ? (
            <div className="absolute right-3 bottom-3 z-20 flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white/90 p-1 opacity-85 shadow-md backdrop-blur-md transition-opacity duration-150 hover:opacity-100 focus-within:opacity-100 dark:border-slate-700/80 dark:bg-[#0B0F17]/90">
              {banners.length > 1 && (
                <select
                  value={activeBanner.id}
                  onChange={(e) => {
                    setImgError(false);
                    onSelectBanner(e.target.value || null);
                  }}
                  aria-label="เปลี่ยนภาพกิจกรรม"
                  className="max-w-[150px] rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800 focus:outline-none dark:bg-[#131924] dark:text-slate-200"
                >
                  {banners.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() =>
                  onUpdateBanner(activeBanner.id, {
                    bgOpacity: cycleBgOpacity(activeBanner.bgOpacity ?? 55),
                  })
                }
                title="ปรับความเข้มฉากหลังเพื่อให้อ่านตัวอักษรชัดเจน"
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap shrink-0 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                ความทึบ {activeBanner.bgOpacity ?? 55}%
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateBanner(activeBanner.id, {
                    fitMode: activeBanner.fitMode === 'cover' ? 'contain' : 'cover',
                  })
                }
                title={
                  activeBanner.fitMode === 'cover'
                    ? 'แสดงภาพพอดีกรอบ (ไม่ตัดขอบ)'
                    : 'ขยายภาพเต็มกรอบ (Cover)'
                }
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-slate-600 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                {activeBanner.fitMode === 'cover' ? (
                  <Minimize className="h-3.5 w-3.5" />
                ) : (
                  <Maximize className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateBanner(activeBanner.id, {
                    displayMode: 'banner',
                  })
                }
                title="สลับกลับเป็นแถบแบนเนอร์ด้านล่าง"
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <PanelBottom className="h-3.5 w-3.5" />
                <span>แบนเนอร์ล่าง</span>
              </button>

              <button
                type="button"
                onClick={() => setIsManagerOpen(true)}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-slate-900 px-2.5 text-xs font-medium text-amber-300 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                เปลี่ยนภาพ
              </button>
            </div>
          ) : null
        ) : (
          /* Active Event Banner Display — Flush width & natural image height */
          <div className="group relative w-full overflow-hidden border-t border-slate-200 bg-slate-100 dark:border-slate-800/80 dark:bg-[#0B0F17]">
            <img
              src={activeBanner.imageDataUrl}
              alt={activeBanner.name}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className={
                activeBanner.fitMode === 'contain'
                  ? 'block h-40 w-full object-cover'
                  : 'block h-auto w-full'
              }
            />

            {/* Unobtrusive Top-Right Controls (fade in on hover, hidden while drawing) */}
            {!isDrawing && (
              <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 p-1 opacity-0 shadow-sm backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100 dark:border-slate-700/80 dark:bg-[#0B0F17]/90">
                {banners.length > 1 && (
                  <select
                    value={activeBanner.id}
                    onChange={(e) => {
                      setImgError(false);
                      onSelectBanner(e.target.value || null);
                    }}
                    aria-label="เปลี่ยนแบนเนอร์กิจกรรม"
                    className="max-w-[160px] rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800 focus:outline-none dark:bg-[#131924] dark:text-slate-200"
                  >
                    {banners.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onUpdateBanner(activeBanner.id, {
                      displayMode: 'background',
                      bgOpacity: activeBanner.bgOpacity ?? 55,
                    })
                  }
                  title="สลับเป็นภาพพื้นหลังเต็มกรอบเวที (Background)"
                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                  <span>Background เต็มกรอบ</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateBanner(activeBanner.id, {
                      fitMode: activeBanner.fitMode === 'cover' ? 'contain' : 'cover',
                    })
                  }
                  title={
                    activeBanner.fitMode === 'cover'
                      ? 'จำกัดความสูงแบบย่อ (Compact)'
                      : 'ปรับความสูงตามสัดส่วนภาพจริง'
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-slate-600 transition-colors hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  {activeBanner.fitMode === 'cover' ? (
                    <Minimize className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize className="h-3.5 w-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsManagerOpen(true)}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-slate-900 px-2.5 text-xs font-medium text-amber-300 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  เปลี่ยนกิจกรรม
                </button>
              </div>
            )}
          </div>
        )
      ) : (
        /* Empty / Hidden Banner Dropzone */
        <div className="px-6 pb-6 lg:px-10 lg:pb-8">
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
              if (file) handleFiles(file);
            }}
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3.5 transition-colors ${
              isDragging
                ? 'border-amber-500 bg-amber-50 dark:border-amber-400 dark:bg-amber-500/10'
                : 'border-slate-300 bg-slate-50/80 hover:border-slate-400 dark:border-slate-800 dark:bg-[#0B0F17]/60 dark:hover:border-slate-700'
            }`}
          >
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-w-[220px] flex-1 items-center gap-3 text-left"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-amber-500 dark:border-slate-800 dark:bg-[#131924] dark:text-amber-400">
                <ImagePlus className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  ใส่รูปแบนเนอร์ / ภาพพื้นหลังกิจกรรม (Background)
                </div>
                <div className="text-xs text-slate-500">
                  คลิกหรือลากไฟล์รูปภาพมาวางที่นี่ เลือกแสดงเป็นแถบด้านล่างหรือพื้นหลังเต็มกรอบได้
                </div>
              </div>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#131924]">
                <button
                  type="button"
                  onClick={() => setUploadDisplayMode('banner')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    uploadDisplayMode === 'banner'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  แบนเนอร์ล่าง
                </button>
                <button
                  type="button"
                  onClick={() => setUploadDisplayMode('background')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    uploadDisplayMode === 'background'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  พื้นหลังเต็มกรอบ
                </button>
              </div>

              {banners.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsManagerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-amber-500/50 hover:text-amber-700 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-200 dark:hover:border-amber-400/50 dark:hover:text-amber-300"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  เลือกกิจกรรมที่บันทึกไว้ ({banners.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                อัปโหลดรูป
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Event Banner Manager Modal */}
      {isManagerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm dark:bg-black/75"
          role="dialog"
          aria-modal="true"
          aria-labelledby="banner-manager-title"
        >
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-[#131924] dark:text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h3 id="banner-manager-title" className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  จัดการแบนเนอร์และภาพพื้นหลังกิจกรรม
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  บันทึกภาพไว้หลายกิจกรรม และสลับแสดงเป็นแถบแบนเนอร์ด้านล่างหรือพื้นหลังเต็มกรอบเวทีได้ทันที
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsManagerOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                aria-label="ปิดหน้าต่างจัดการแบนเนอร์"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Upload New Activity Banner */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#0B0F17]">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    เพิ่มภาพกิจกรรมใหม่
                  </label>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#131924]">
                    <button
                      type="button"
                      onClick={() => setUploadDisplayMode('banner')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        uploadDisplayMode === 'banner'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      <PanelBottom className="h-3 w-3" />
                      แบนเนอร์ล่าง
                    </button>
                    <button
                      type="button"
                      onClick={() => setUploadDisplayMode('background')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        uploadDisplayMode === 'background'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      <ImageIcon className="h-3 w-3" />
                      พื้นหลังเต็มกรอบ
                    </button>
                  </div>
                </div>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={uploadEventName}
                    onChange={(e) => setUploadEventName(e.target.value)}
                    placeholder="ชื่อกิจกรรม เช่น งานเลี้ยงปีใหม่ 2026"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#131924] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400"
                  >
                    <ImagePlus className="h-4 w-4" />
                    เลือกรูปภาพ
                  </button>
                </div>
              </div>

              {/* Saved Banners List */}
              {banners.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  ยังไม่มีแบนเนอร์ที่บันทึกไว้
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>แบนเนอร์ที่บันทึกไว้ ({banners.length})</span>
                    {activeBanner && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectBanner(null);
                          setIsManagerOpen(false);
                        }}
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        ซ่อนแบนเนอร์บนเวที
                      </button>
                    )}
                  </div>

                  {banners.map((banner) => {
                    const isActive = banner.id === activeBannerId;
                    const isEditing = editingId === banner.id;
                    const mode: BannerDisplayMode = banner.displayMode ?? 'banner';
                    const bgOpacity = banner.bgOpacity ?? 55;

                    return (
                      <div
                        key={banner.id}
                        className={`overflow-hidden rounded-xl border transition-colors ${
                          isActive
                            ? 'border-amber-500/70 bg-amber-50/30 dark:border-amber-400/70 dark:bg-[#0B0F17]'
                            : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#0B0F17]/70'
                        }`}
                      >
                        <div className="h-20 w-full border-b border-slate-200 bg-slate-100 dark:border-slate-800/80 dark:bg-[#070A10]">
                          <img
                            src={banner.imageDataUrl}
                            alt={banner.name}
                            referrerPolicy="no-referrer"
                            className={`h-full w-full ${
                              banner.fitMode === 'cover' ? 'object-cover' : 'object-contain p-1.5'
                            }`}
                          />
                        </div>
                        <div className="space-y-2.5 px-3.5 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              {isEditing ? (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    if (editingName.trim()) {
                                      onUpdateBanner(banner.id, { name: editingName.trim() });
                                    }
                                    setEditingId(null);
                                  }}
                                  className="flex flex-1 items-center gap-2"
                                >
                                  <input
                                    type="text"
                                    value={editingName}
                                    onChange={(e) => setEditingName(e.target.value)}
                                    autoFocus
                                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#131924] dark:text-white dark:focus:border-amber-400"
                                  />
                                  <button
                                    type="submit"
                                    className="rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950"
                                  >
                                    บันทึก
                                  </button>
                                </form>
                              ) : (
                                <>
                                  <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                                    {banner.name}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingId(banner.id);
                                      setEditingName(banner.name);
                                    }}
                                    className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                    aria-label={`เปลี่ยนชื่อ ${banner.name}`}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-[#131924]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateBanner(banner.id, { displayMode: 'banner' })
                                  }
                                  className={`rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                                    mode === 'banner'
                                      ? 'bg-amber-500 text-slate-950'
                                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                                  }`}
                                >
                                  แบนเนอร์ล่าง
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateBanner(banner.id, {
                                      displayMode: 'background',
                                      bgOpacity: banner.bgOpacity ?? 55,
                                    })
                                  }
                                  className={`rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                                    mode === 'background'
                                      ? 'bg-amber-500 text-slate-950'
                                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                                  }`}
                                >
                                  Background เต็มกรอบ
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateBanner(banner.id, {
                                    fitMode: banner.fitMode === 'cover' ? 'contain' : 'cover',
                                  })
                                }
                                className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:border-slate-400 hover:text-slate-900 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white"
                              >
                                {mode === 'background'
                                  ? banner.fitMode === 'cover'
                                    ? 'เต็มกรอบ (Cover)'
                                    : 'พอดีกรอบ (Contain)'
                                  : banner.fitMode === 'cover'
                                    ? 'ความสูงตามภาพ'
                                    : 'ย่อความสูง'}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setImgError(false);
                                  onSelectBanner(banner.id);
                                  setIsManagerOpen(false);
                                }}
                                className={`inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                                  isActive
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                                }`}
                              >
                                {isActive ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    กำลังใช้งาน
                                  </>
                                ) : (
                                  'ใช้ภาพนี้'
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => onDeleteBanner(banner.id)}
                                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 dark:text-slate-500 dark:hover:text-rose-400"
                                aria-label={`ลบ ${banner.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {mode === 'background' && (
                            <div className="flex items-center gap-3 border-t border-slate-200/80 pt-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                              <span className="whitespace-nowrap shrink-0">ความเข้มฉากหลัง (ให้อ่านง่าย)</span>
                              <input
                                type="range"
                                min={10}
                                max={85}
                                step={5}
                                value={bgOpacity}
                                onChange={(e) =>
                                  onUpdateBanner(banner.id, { bgOpacity: Number(e.target.value) })
                                }
                                className="h-1.5 flex-1 cursor-pointer accent-amber-500"
                                aria-label={`ความเข้มฉากหลังของ ${banner.name}`}
                              />
                              <span className="w-10 text-right font-mono tabular-nums">
                                {bgOpacity}%
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
