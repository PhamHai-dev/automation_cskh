import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AppError } from '../../middlewares/error.middleware';
import { prisma } from '../../prisma/client';
import { cellText, loadOptimizedWorkbook, parseSheetDate } from '../imports/sheet-sync.parser';
import { activePeople, audit, serializable } from './shift-handovers.repository';

const compact = (value: string) => value.trim().normalize('NFC').replace(/\s+/g, ' ').toUpperCase();
const importHash = (fields: (string | number)[]) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
const sources = {
  '5.cangaybangiao': { origin: 'DAY', kind: 'outgoing', offset: 0 },
  'bangiaocangay': { origin: 'DAY', kind: 'day', offset: 0 },
  '6.nhatkycatoi': { origin: 'NIGHT', kind: 'cvht', offset: 1 },
  'nhatkytruccatoi': { origin: 'NIGHT', kind: 'ctv', offset: 1 },
} as const;
const sheetKey = (name: string) => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s]/g, '');

export async function previewHandoverImport(buffer: Buffer) {
  let workbook;
  try {
    workbook = await loadOptimizedWorkbook(buffer, [
      '5. Ca ngày bàn giao', '5.Ca ngày bàn giao', '6.Nhật ký ca tối', 'Bàn giao ca ngày', 'Nhật ký trực ca tối',
    ]);
  } catch {
    throw new AppError(400, 'Không đọc được workbook .xlsx');
  }
  const owners = await activePeople(prisma, 'CS');
  const rows = [];
  for (const sheet of workbook.worksheets) {
    const source = sources[sheetKey(sheet.name) as keyof typeof sources];
    if (!source) continue;
    for (let number = 2; number <= sheet.rowCount; number++) {
      const row = sheet.getRow(number);
      const get = (column: number) => cellText(row.getCell(column)).trim();
      const issue = get(4 + source.offset);
      const subjectCode = get(2 + source.offset);
      const subjectName = get(3 + source.offset);
      if (!issue && !subjectCode && !subjectName) continue;
      const date = parseSheetDate(row.getCell(1 + source.offset).value);
      const workDate = date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : '';
      const rawOwner = compact(get(5 + source.offset)).replace(/[-_ ]/g, '');
      const matches = rawOwner ? owners.filter(owner => [owner.code, owner.staff_code].some(
        code => code && compact(code).replace(/[-_ ]/g, '') === rawOwner,
      )) : [];
      const owner = matches.length === 1 ? matches[0] : null;
      const result = source.kind === 'day' || source.kind === 'cvht' ? compact(get(7)) : '';
      const closed = result === 'HOÀN THÀNH' || result === 'ĐÃ XỬ LÝ';
      const knownOpen = result === 'CHƯA HOÀN THÀNH' || result === 'ĐANG XỬ LÝ';
      const identity = [source.origin, workDate, compact(subjectCode), compact(subjectName), compact(issue), owner?.id ?? rawOwner];
      const key = importHash(identity);
      // Existing rows may carry an import key from before the program field was retired.
      const legacyKeys = ['KAIWA', 'JLPT'].map(program => importHash([program, ...identity]));
      rows.push({
        key, legacyKeys, sheet: sheet.name, row: number, date: workDate, issue, subjectCode, subjectName,
        owner: owner?.code || owner?.name || get(5 + source.offset), csId: owner?.id,
        status: closed ? 'CLOSED' : !owner || !workDate || !issue || issue.length > 4000 ||
          subjectCode.length > 191 || subjectName.length > 191 ? 'INVALID' : knownOpen ? 'OPEN' : 'REVIEW',
        origin: source.origin, kind: source.kind, knownOpen,
        note: source.kind === 'day' ? get(8) : source.kind === 'ctv' ? get(7) : '',
        handling: source.kind === 'cvht' ? get(8) : '',
      });
    }
  }
  if (!rows.length) throw new AppError(400, 'Không tìm thấy dòng bàn giao trong workbook');
  const codes = [...new Set(rows.map(row => row.subjectCode).filter(Boolean))];
  const enrollments = await prisma.enrollment.findMany({
    where: { student: { deleted_at: null, external_id: { in: codes } } },
    select: { id: true, cs_id: true, student: { select: { external_id: true } } },
  });
  const byCode = new Map<string, typeof enrollments>();
  for (const enrollment of enrollments) {
    const code = compact(enrollment.student.external_id || '');
    const matching = byCode.get(code) ?? [];
    matching.push(enrollment);
    byCode.set(code, matching);
  }
  const resolved = rows.map(row => {
    const linked = byCode.get(compact(row.subjectCode)) ?? [];
    const candidates = linked.filter(entry => entry.cs_id === row.csId);
    const enrollmentId = candidates.length === 1 ? candidates[0].id : null;
    const status = row.status === 'OPEN' && !enrollmentId ? 'REVIEW' : row.status;
    const reviewReason = status === 'REVIEW'
      ? [
          !row.knownOpen && 'Tình trạng nguồn cần xác nhận',
          !row.subjectCode && 'Thiếu mã đối tượng',
          row.subjectCode && !enrollmentId && 'Mã chưa ghép được một ghi danh',
        ].filter(Boolean).join(' · ')
      : null;
    return { ...row, status, enrollmentId, reviewReason };
  });
  const byKey = new Map<string, typeof resolved>();
  for (const row of resolved) {
    const matching = byKey.get(row.key) || [];
    matching.push(row);
    byKey.set(row.key, matching);
  }
  const keys = [...byKey.values()].flatMap(([row]) => [row.key, ...row.legacyKeys]);
  const existing = new Set((await prisma.shiftHandover.findMany({
    where: { import_key: { in: keys } }, select: { import_key: true },
  })).map(row => row.import_key));
  const preference = ['cvht', 'day', 'ctv', 'outgoing'];
  for (const matching of byKey.values()) {
    matching.sort((a, b) => preference.indexOf(a.kind) - preference.indexOf(b.kind));
    const first = matching[0];
    if (existing.has(first.key) || first.legacyKeys.some(key => existing.has(key))) first.status = 'EXISTS';
    if (matching.some(row => row.status === 'CLOSED') && first.status !== 'EXISTS') first.status = 'CLOSED';
    for (const row of matching.slice(1)) row.status = 'DUPLICATE';
  }
  return resolved.map(({ legacyKeys, ...row }) => row);
}

export async function commitHandoverImport(buffer: Buffer, selected: string[], actorId: number) {
  const preview = await previewHandoverImport(buffer);
  const byKey = new Map(preview.filter(row => row.status !== 'DUPLICATE').map(row => [row.key, row]));
  const rows: Prisma.ShiftHandoverCreateManyInput[] = [];
  let already = 0;
  for (const key of new Set(selected)) {
    const row = byKey.get(key);
    if (row?.status === 'EXISTS') {
      already++;
      continue;
    }
    if (!row?.csId || !['OPEN', 'REVIEW'].includes(row.status)) {
      throw new AppError(409, 'Có dòng đã chọn không còn phù hợp để nhập');
    }
    const draft = row.kind === 'outgoing';
    rows.push({
      import_key: key, work_date: new Date(row.date + 'T00:00:00Z'),
      origin: row.origin, issue: row.issue, cs_id: row.csId, created_by_id: actorId,
      enrollment_id: row.enrollmentId,
      subject_code: row.subjectCode || null, subject_name: row.subjectName || null,
      state: draft ? 'DRAFT' : 'RETURNED', cvht_result: draft ? null : row.kind === 'cvht' && row.knownOpen ? 'IN_PROGRESS' : 'PENDING',
      returned_at: draft ? null : new Date(),
      situation: row.kind === 'day' && row.knownOpen ? 'INCOMPLETE' : null,
      night_note: row.note || null, handling: row.handling || null,
    });
  }
  return serializable(async tx => {
    if (!rows.length) return { imported: 0, existing: already };
    const owners = new Set((await activePeople(tx, 'CS')).map(person => person.id));
    if (rows.some(row => !owners.has(row.cs_id))) throw new AppError(409, 'CVHT đã thay đổi. Vui lòng xem trước lại.');
    const saved = await tx.shiftHandover.createMany({ data: rows, skipDuplicates: true });
    await audit(tx, actorId, 'IMPORTED', 0, { count: saved.count, keys: rows.map(row => row.import_key!) }, undefined, 'HandoverImport');
    return { imported: saved.count, existing: already + rows.length - saved.count };
  });
}
