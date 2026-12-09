import { getLocalIsoDate } from '../utils/localDate.js';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';

interface AppleDatePickerProps {
  value: string; // YYYY-MM-DD or ''
  onChange: (nextDate: string) => void;
  placeholder?: string;
  minDate?: string;
  rangeStart?: string;
  rangeEnd?: string;
  variant?: 'card' | 'inline';
  compact?: boolean;
  align?: 'left' | 'right';
  ariaLabel?: string;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  return { year: y, month: m - 1, day: d };
}

function formatDisplayDate(iso: string, compact: boolean): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return '';
  const dt = new Date(parsed.year, parsed.month, parsed.day);
  const wd = WEEKDAYS[dt.getDay()];
  if (compact) {
    return `${parsed.year}/${pad2(parsed.month + 1)}/${pad2(parsed.day)}`;
  }
  return `${parsed.year}年${parsed.month + 1}月${parsed.day}日 周${wd}`;
}

interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

function buildMonthGrid(year: number, month: number): CalendarCell[] {
  const firstDayOfWeek = new Date(year, month, 1).getDay(); // 0 = Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells: CalendarCell[] = [];

  // 上月补位
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(year, month - 1, d);
    cells.push({
      iso: toIsoDate(prevDate.getFullYear(), prevDate.getMonth(), prevDate.getDate()),
      day: d,
      inCurrentMonth: false,
    });
  }

  // 当月日期
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      iso: toIsoDate(year, month, d),
      day: d,
      inCurrentMonth: true,
    });
  }

  // 下月补齐至 42 格（6 行，高度稳定无跳动）
  let nextDay = 1;
  while (cells.length < 42) {
    const nextDate = new Date(year, month + 1, nextDay);
    cells.push({
      iso: toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()),
      day: nextDay,
      inCurrentMonth: false,
    });
    nextDay += 1;
  }

  return cells;
}

export function AppleDatePicker({
  value,
  onChange,
  placeholder = '选择日期',
  minDate,
  rangeStart,
  rangeEnd,
  variant = 'card',
  compact = false,
  align = 'left',
  ariaLabel,
}: AppleDatePickerProps) {
  const todayIso = useMemo(() => getLocalIsoDate(), []);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(() => {
    const p = parseIsoDate(value) ?? parseIsoDate(rangeStart ?? '') ?? parseIsoDate(todayIso)!;
    return p.year;
  });
  const [viewMonth, setViewMonth] = useState<number>(() => {
    const p = parseIsoDate(value) ?? parseIsoDate(rangeStart ?? '') ?? parseIsoDate(todayIso)!;
    return p.month;
  });
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'bottom' | 'top' }>({
    top: 0,
    left: 0,
    placement: 'bottom',
  });

  // 打开时同步视图月份到当前值 / 关联起始日期 / 今天
  const handleToggle = () => {
    if (!open) {
      const target =
        parseIsoDate(value) ??
        parseIsoDate(rangeStart ?? '') ??
        parseIsoDate(minDate ?? '') ??
        parseIsoDate(todayIso)!;
      setViewYear(target.year);
      setViewMonth(target.month);
      setMonthPickerOpen(false);
    }
    setOpen((prev) => !prev);
  };

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popW = 304;
    const popH = 356;
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = align === 'right' ? rect.right - popW : rect.left;
    left = Math.max(12, Math.min(left, vw - popW - 12));

    const spaceBelow = vh - rect.bottom;
    const spaceAbove = rect.top;
    let placement: 'bottom' | 'top' = 'bottom';
    let top = rect.bottom + gap;

    if (spaceBelow < popH + gap && spaceAbove > spaceBelow) {
      placement = 'top';
      top = Math.max(12, rect.top - popH - gap);
    } else {
      top = Math.min(rect.bottom + gap, vh - popH - 12);
    }

    setCoords({ top, left, placement });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition]);

  const cells = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const stepMonth = (delta: -1 | 1) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const handleSelectDate = (iso: string) => {
    if (minDate && iso < minDate) return;
    onChange(iso);
    setOpen(false);
  };

  const handleSelectToday = () => {
    if (minDate && todayIso < minDate) {
      const p = parseIsoDate(minDate);
      if (p) {
        setViewYear(p.year);
        setViewMonth(p.month);
      }
      return;
    }
    onChange(todayIso);
    setOpen(false);
  };

  const displayLabel = formatDisplayDate(value, compact);

  const normalizedRange = useMemo(() => {
    if (!rangeStart || !rangeEnd) return null;
    return rangeStart <= rangeEnd
      ? { start: rangeStart, end: rangeEnd }
      : { start: rangeEnd, end: rangeStart };
  }, [rangeStart, rangeEnd]);

  const triggerClass =
    variant === 'inline'
      ? 'w-full h-7 flex items-center justify-between gap-2 bg-transparent text-left text-[15px] leading-normal tabular-nums focus:outline-none cursor-pointer group'
      : `mt-1.5 w-full h-11 rounded-2xl border bg-white dark:bg-[#11151E] px-4 flex items-center justify-between gap-2 text-left text-sm leading-normal tabular-nums transition-all cursor-pointer group ${
          open
            ? 'border-[#0071E3] dark:border-[#0A84FF] ring-3 ring-[#0071E3]/15'
            : 'border-black/12 dark:border-white/12 hover:border-black/22 dark:hover:border-white/22'
        }`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-label={ariaLabel || placeholder}
        aria-expanded={open}
        className={triggerClass}
      >
        <span
          className={`truncate ${
            displayLabel
              ? variant === 'inline'
                ? 'font-medium text-[#1D1D1F]'
                : 'text-[#1D1D1F]'
              : 'text-[#86868B] font-normal'
          }`}
        >
          {displayLabel || placeholder}
        </span>
        <CalendarIcon
          className={`w-4 h-4 shrink-0 transition-colors ${
            open ? 'text-[#0071E3]' : 'text-[#86868B] group-hover:text-[#1D1D1F]'
          }`}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={popoverRef}
                initial={{
                  opacity: 0,
                  scale: 0.96,
                  y: coords.placement === 'bottom' ? -6 : 6,
                }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  scale: 0.96,
                  y: coords.placement === 'bottom' ? -4 : 4,
                }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: 'fixed',
                  top: coords.top,
                  left: coords.left,
                  width: 304,
                  zIndex: 1400,
                }}
                className="rounded-[22px] bg-white/95 backdrop-blur-2xl border border-black/[0.08] shadow-[0_24px_64px_rgba(15,23,42,0.16),0_4px_16px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.92)] p-4 select-none text-[#1D1D1F]"
              >
                {/* 顶部：Apple 风格年月切换与左右翻月按钮 */}
                <div className="flex items-center justify-between mb-3 px-0.5">
                  <button
                    type="button"
                    onClick={() => setMonthPickerOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 -ml-2 rounded-xl hover:bg-black/[0.04] text-[15px] font-semibold tracking-tight text-[#1D1D1F] tabular-nums transition-colors cursor-pointer"
                  >
                    <span>
                      {viewYear}年 {viewMonth + 1}月
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#0071E3] transition-transform duration-150 ${
                        monthPickerOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {!monthPickerOpen ? (
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => stepMonth(-1)}
                        className="w-8 h-8 rounded-full hover:bg-black/[0.05] active:bg-black/[0.09] text-[#0071E3] flex items-center justify-center transition-colors cursor-pointer"
                        aria-label="上个月"
                      >
                        <ChevronLeft className="w-[18px] h-[18px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepMonth(1)}
                        className="w-8 h-8 rounded-full hover:bg-black/[0.05] active:bg-black/[0.09] text-[#0071E3] flex items-center justify-center transition-colors cursor-pointer"
                        aria-label="下个月"
                      >
                        <ChevronRight className="w-[18px] h-[18px]" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewYear((y) => y - 1)}
                        className="w-7 h-7 rounded-full hover:bg-black/[0.05] text-[#0071E3] flex items-center justify-center cursor-pointer"
                        aria-label="上一年"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="text-xs font-semibold text-[#1D1D1F] tabular-nums min-w-[44px] text-center">
                        {viewYear}
                      </span>
                      <button
                        type="button"
                        onClick={() => setViewYear((y) => y + 1)}
                        className="w-7 h-7 rounded-full hover:bg-black/[0.05] text-[#0071E3] flex items-center justify-center cursor-pointer"
                        aria-label="下一年"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* 年月快捷网格 or 标准月历视图 */}
                {monthPickerOpen ? (
                  <div className="grid grid-cols-3 gap-2 py-2">
                    {MONTHS.map((label, idx) => {
                      const isCurrent = idx === viewMonth;
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => {
                            setViewMonth(idx);
                            setMonthPickerOpen(false);
                          }}
                          className={`h-11 rounded-2xl text-xs font-medium tabular-nums transition-all cursor-pointer ${
                            isCurrent
                              ? 'bg-[#0071E3] text-white font-semibold shadow-[0_4px_12px_rgba(0,113,227,0.28)]'
                              : 'bg-[#F5F5F7]/80 hover:bg-[#E8E8ED] text-[#1D1D1F]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    {/* 星期栏 */}
                    <div className="grid grid-cols-7 mb-1.5">
                      {WEEKDAYS.map((wd, idx) => (
                        <div
                          key={wd}
                          className={`h-7 flex items-center justify-center text-[11px] font-medium ${
                            idx === 0 || idx === 6 ? 'text-[#86868B]/80' : 'text-[#86868B]'
                          }`}
                        >
                          {wd}
                        </div>
                      ))}
                    </div>

                    {/* 日期网格 */}
                    <div className="grid grid-cols-7 gap-y-0.5">
                      {cells.map((cell) => {
                        const isSelected = value === cell.iso;
                        const isToday = todayIso === cell.iso;
                        const isDisabled = Boolean(minDate && cell.iso < minDate);
                        const isRangeStart = normalizedRange?.start === cell.iso;
                        const isRangeEnd = normalizedRange?.end === cell.iso;
                        const isInRange = Boolean(
                          normalizedRange &&
                            cell.iso > normalizedRange.start &&
                            cell.iso < normalizedRange.end,
                        );
                        const hasRangeSpan = Boolean(
                          normalizedRange && normalizedRange.start !== normalizedRange.end,
                        );

                        return (
                          <div
                            key={cell.iso}
                            className="relative h-9 flex items-center justify-center"
                          >
                            {/* 多日区间连续柔和底带 */}
                            {hasRangeSpan && (isInRange || isRangeStart || isRangeEnd) && (
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute inset-y-0.5 bg-[#0071E3]/[0.10] ${
                                  isRangeStart
                                    ? 'left-1/2 right-0'
                                    : isRangeEnd
                                      ? 'left-0 right-1/2'
                                      : 'inset-x-0'
                                }`}
                              />
                            )}

                            <button
                              type="button"
                              disabled={isDisabled}
                              onClick={() => handleSelectDate(cell.iso)}
                              className={`relative z-10 w-8 h-8 rounded-full text-[13px] tabular-nums flex items-center justify-center transition-all ${
                                isDisabled
                                  ? 'text-[#D2D2D7] cursor-not-allowed'
                                  : isSelected
                                    ? 'bg-[#0071E3] text-white font-semibold shadow-[0_4px_12px_rgba(0,113,227,0.34)] cursor-pointer'
                                    : isRangeStart || isRangeEnd
                                      ? 'bg-[#0071E3]/16 text-[#0071E3] font-semibold hover:bg-[#0071E3]/24 cursor-pointer'
                                      : isToday
                                        ? 'bg-[#0071E3]/[0.10] text-[#0071E3] font-semibold hover:bg-[#0071E3]/[0.18] cursor-pointer'
                                        : cell.inCurrentMonth
                                          ? 'text-[#1D1D1F] hover:bg-black/[0.06] cursor-pointer'
                                          : 'text-[#C7C7CC] hover:bg-black/[0.04] hover:text-[#6E6E73] cursor-pointer'
                              }`}
                            >
                              {cell.day}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* 底部快捷栏：清除 & 今天 */}
                <div className="mt-3 pt-2.5 border-t border-black/[0.06] flex items-center justify-between text-xs">
                  {value ? (
                    <button
                      type="button"
                      onClick={() => {
                        onChange('');
                        setOpen(false);
                      }}
                      className="px-2 py-1 -ml-2 rounded-lg text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.04] font-medium transition-colors cursor-pointer"
                    >
                      清除
                    </button>
                  ) : (
                    <span className="text-[11px] text-[#86868B]">
                      {minDate ? `不早于 ${minDate}` : '点选日期'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleSelectToday}
                    className="px-2.5 py-1 -mr-2 rounded-lg text-[#0071E3] hover:bg-[#0071E3]/[0.08] font-medium transition-colors cursor-pointer"
                  >
                    今天
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
