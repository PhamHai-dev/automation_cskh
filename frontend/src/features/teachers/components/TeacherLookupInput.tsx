import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { Input } from '../../../components/ui/Input';
import type { Teacher } from '../types/teachers.types';

interface TeacherLookupInputProps {
  by: 'code' | 'name';
  value: string;
  teachers: Teacher[];
  disabled?: boolean;
  loading?: boolean;
  onChange: (value: string) => void;
  onSelect: (teacher: Teacher) => void;
}

const normalizeSearch = (text: string) =>
  text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

export function TeacherLookupInput({ by, value, teachers, disabled, loading, onChange, onSelect }: TeacherLookupInputProps) {
  const id = useId();
  const menuId = `${id}-teachers`;
  const label = by === 'code' ? 'Mã giáo viên' : 'Tên giáo viên';
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const expanded = open && !disabled;
  const query = normalizeSearch(value);
  const options = query ? teachers.filter((teacher) => normalizeSearch(teacher[by]).includes(query)) : teachers;
  const activeOption = options[highlighted];

  useLayoutEffect(() => {
    if (!expanded) return;
    const updatePosition = (event?: Event) => {
      if (event?.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const input = inputRef.current;
      if (!input) return;
      const rect = input.getBoundingClientRect();
      const scrollArea = input.closest('.overflow-y-auto')?.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const gap = 4;
      const above = rect.top - viewportTop - gap;
      const below = viewportBottom - rect.bottom - gap;
      if (rect.bottom <= (scrollArea?.top ?? viewportTop) || rect.top >= (scrollArea?.bottom ?? viewportBottom)) {
        setPosition(null);
        return;
      }
      const openAbove = below < 256 && above > below;
      setPosition({
        left: rect.left,
        width: rect.width,
        maxHeight: Math.max(0, Math.min(256, openAbove ? above : below)),
        ...(openAbove ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
      });
    };
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    window.visualViewport?.addEventListener('resize', updatePosition);
    window.visualViewport?.addEventListener('scroll', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
      window.visualViewport?.removeEventListener('resize', updatePosition);
      window.visualViewport?.removeEventListener('scroll', updatePosition);
    };
  }, [expanded]);

  useEffect(() => {
    menuRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeOption]);

  const close = () => {
    setOpen(false);
    setHighlighted(-1);
  };

  const selectTeacher = (teacher: Teacher) => {
    close();
    onSelect(teacher);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (options.length) {
        const next = event.key === 'ArrowDown'
          ? Math.min(highlighted + 1, options.length - 1)
          : highlighted <= 0 ? options.length - 1 : highlighted - 1;
        setHighlighted(next);
      }
    } else if (event.key === 'Enter' && expanded) {
      event.preventDefault();
      const teacher = activeOption ?? (options.length === 1 ? options[0] : undefined);
      if (teacher) selectTeacher(teacher);
    }
  };

  const menuVisible = expanded && position != null;

  return (
    <>
      <Input
        ref={inputRef}
        label={label}
        labelClassName="normal-case tracking-normal"
        value={value}
        disabled={disabled}
        placeholder={by === 'code' ? 'Nhập mã giáo viên' : 'Nhập tên giáo viên'}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={menuVisible}
        aria-controls={menuVisible ? menuId : undefined}
        aria-activedescendant={menuVisible && activeOption ? `${menuId}-${activeOption.id}` : undefined}
        autoComplete="off"
        rightIcon={
          <button
            type="button"
            tabIndex={-1}
            aria-label={menuVisible ? 'Đóng gợi ý giáo viên' : 'Mở gợi ý giáo viên'}
            disabled={disabled}
            className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted hover:bg-surface-muted"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              inputRef.current?.focus();
              if (menuVisible) close();
              else setOpen(true);
            }}
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        }
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={handleKeyDown}
        onChange={(event) => {
          setOpen(true);
          setHighlighted(-1);
          onChange(event.target.value);
        }}
      />
      {menuVisible && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="listbox"
          aria-label={label}
          className="fixed z-[150] overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-1 text-xs shadow-xl"
          style={position}
        >
          {options.length ? options.map((teacher) => (
            <div
              key={teacher.id}
              id={`${menuId}-${teacher.id}`}
              role="option"
              aria-selected={teacher.id === activeOption?.id}
              className="cursor-pointer break-words rounded-lg px-2.5 py-2 hover:bg-primary-soft aria-selected:bg-primary-soft"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => selectTeacher(teacher)}
            >
              <div className="font-semibold text-text-primary">{teacher[by]}</div>
              <div className="text-text-muted">{by === 'code' ? teacher.name : teacher.code}</div>
            </div>
          )) : (
            <div role="option" aria-disabled="true" className="px-2.5 py-2 text-text-muted">
              {loading ? 'Đang tải giáo viên…' : 'Không tìm thấy giáo viên phù hợp.'}
            </div>
          )}
        </div>,
        inputRef.current?.closest('[role="dialog"]') ?? document.body,
      )}
    </>
  );
}
