import { EditIcon } from '../../../components/ui/EditIcon';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { teachersApi } from '../api/teachers.api';
import { TEACHING_PROGRAM_LABELS } from '../types/teachers.types';
import type { Teacher, TeacherTeachingProgram, CreateTeacherDTO, UpdateTeacherDTO } from '../types/teachers.types';
import { PageContainer } from '../../../components/common/PageContainer';
import { PageHeader } from '../../../components/common/PageHeader';
import { DataTable, Column } from '../../../components/common/DataTable';
import { FilterBar, type ActiveFilterChip } from '../../../components/common/FilterBar';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Input } from '../../../components/ui/Input';
import { Select } from '../../../components/ui/Select';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { useAuth } from '../../../contexts/AuthContext';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { invalidateQueries } from '../../../hooks/useQuery';
import { useTeachers } from '../hooks/useTeachers';
import { Plus, Search, UserPlus, Key, Trash2 } from 'lucide-react';

export const TeachersPage: React.FC = () => {
  const toast = useToast();
  const { user } = useAuth();
  const isAdmin = user?.roles.includes('ADMIN') ?? false;
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const debouncedSearch = useDebouncedValue(searchTerm.trim(), 300);
  const [typeFilter, setTypeFilter] = useState(() => searchParams.get('type') || '');
  const [accountStatusFilter, setAccountStatusFilter] = useState(
    () => searchParams.get('accountStatus') || ''
  );
  const [page, setPage] = useState<number>(() => Math.max(1, Number(searchParams.get('page')) || 1));
  const [pageSize, setPageSize] = useState<number>(
    () => Math.max(1, Number(searchParams.get('pageSize')) || 25)
  );

  useEffect(() => {
    const q = searchParams.get('search') || '';
    const t = searchParams.get('type') || '';
    const a = searchParams.get('accountStatus') || '';
    if (q !== searchTerm) setSearchTerm(q);
    if (t !== typeFilter) setTypeFilter(t);
    if (a !== accountStatusFilter) setAccountStatusFilter(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const isFirstFilterRenderRef = useRef(true);
  useEffect(() => {
    if (isFirstFilterRenderRef.current) {
      isFirstFilterRenderRef.current = false;
      return;
    }
    setPage(1);
  }, [debouncedSearch, typeFilter, accountStatusFilter]);

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (searchTerm.trim()) next.set('search', searchTerm.trim());
    else next.delete('search');
    if (typeFilter) next.set('type', typeFilter);
    else next.delete('type');
    if (accountStatusFilter) next.set('accountStatus', accountStatusFilter);
    else next.delete('accountStatus');
    if (page > 1) next.set('page', String(page));
    else next.delete('page');
    if (pageSize !== 25) next.set('pageSize', String(pageSize));
    else next.delete('pageSize');

    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [searchTerm, typeFilter, accountStatusFilter, page, pageSize, searchParams, setSearchParams]);

  const queryParams = useMemo(
    () => ({
      page,
      pageSize,
      search: debouncedSearch || undefined,
      teacher_type: typeFilter || undefined,
      account_status: accountStatusFilter || undefined,
    }),
    [page, pageSize, debouncedSearch, typeFilter, accountStatusFilter]
  );

  const { data: paginatedResult, isLoading: loading } = useTeachers(queryParams);

  const teachers = useMemo(() => paginatedResult?.data || [], [paginatedResult]);
  const meta = paginatedResult?.meta;

  // Modal states: Edit / Create Teacher Info
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<Teacher | null>(null);

  // Modal states: Provision Account
  const [isProvisionModalOpen, setIsProvisionModalOpen] = useState(false);
  const [provisioningTeacher, setProvisioningTeacher] = useState<Teacher | null>(null);
  const [provisionEmail, setProvisionEmail] = useState('');
  const [provisionPassword, setProvisionPassword] = useState('123456');
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Teacher | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Form states: Teacher Info
  const [formData, setFormData] = useState({
    code: '',
    name: '',
    phone: '',
    email: '',
    teacher_type: 'VIETNAMESE' as 'VIETNAMESE' | 'JAPANESE' | 'OTHER',
    teaching_program: '' as TeacherTeachingProgram | '',
    teaching_level: '',
    active: true,
  });

  const openModal = (teacher?: Teacher) => {
    if (teacher) {
      setEditingTeacher(teacher);
      setFormData({
        code: teacher.code,
        name: teacher.name,
        phone: teacher.phone || '',
        email: teacher.email || '',
        teacher_type: teacher.teacher_type || 'VIETNAMESE',
        teaching_program: teacher.teaching_program || '',
        teaching_level: teacher.teaching_level || '',
        active: teacher.active,
      });
    } else {
      setEditingTeacher(null);
      setFormData({
        code: '',
        name: '',
        phone: '',
        email: '',
        teacher_type: 'VIETNAMESE',
        teaching_program: '',
        teaching_level: '',
        active: true,
      });
    }
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingTeacher(null);
  };

  const openProvisionModal = (teacher: Teacher) => {
    setProvisioningTeacher(teacher);
    setProvisionEmail(teacher.email || `${teacher.code.toLowerCase().replace(/[^a-z0-9]/g, '')}@gmail.com`);
    setProvisionPassword('123456');
    setIsProvisionModalOpen(true);
  };

  const closeProvisionModal = () => {
    setIsProvisionModalOpen(false);
    setProvisioningTeacher(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingTeacher) {
        const payload: UpdateTeacherDTO = {
          code: formData.code,
          name: formData.name,
          phone: formData.phone,
          email: formData.email,
          teacher_type: formData.teacher_type,
          teaching_program: formData.teaching_program || null,
          teaching_level: formData.teaching_level.trim() || null,
          active: formData.active,
        };
        await teachersApi.update(editingTeacher.id, payload);
        toast.success('Cập nhật thông tin giáo viên thành công!');
      } else {
        const payload: CreateTeacherDTO = {
          code: formData.code,
          name: formData.name,
          phone: formData.phone,
          email: formData.email,
          teacher_type: formData.teacher_type,
          teaching_program: formData.teaching_program || null,
          teaching_level: formData.teaching_level.trim() || null,
          active: formData.active,
        };
        await teachersApi.create(payload);
        toast.success('Thêm giáo viên mới thành công!');
      }
      closeModal();
      invalidateQueries(['teachers', 'classes', 'students']);
    } catch (err: any) {
      toast.error(err.response?.data?.error?.message || 'Thao tác không thành công');
    }
  };

  const handleProvisionAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!provisioningTeacher) return;
    try {
      setIsProvisioning(true);
      await teachersApi.provisionAccount(provisioningTeacher.id, {
        email: provisionEmail.trim(),
        password: provisionPassword || '123456',
      });
      toast.success(`Đã cấp tài khoản đăng nhập thành công cho ${provisioningTeacher.name}!`);
      closeProvisionModal();
      invalidateQueries('teachers');
    } catch (err: any) {
      toast.error(err.response?.data?.error?.message || 'Cấp tài khoản không thành công');
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !isAdmin || isDeleting) return;

    setIsDeleting(true);
    try {
      await teachersApi.remove(deleteTarget.id);
      setDeleteTarget(null);
      if (page > 1 && teachers.length === 1) setPage(page - 1);
      invalidateQueries(['teachers', 'classes', 'students']);
      toast.success('Đã xóa hồ sơ giáo viên.');
    } catch (err: any) {
      toast.error(err.response?.data?.error?.message || err.response?.data?.message || 'Không thể xóa giáo viên.');
    } finally {
      setIsDeleting(false);
    }
  };

  const teacherTypes: Record<string, string> = {
    VIETNAMESE: 'Giáo viên Việt',
    JAPANESE: 'Giáo viên bản ngữ',
    OTHER: 'Khác',
  };
  const accountStatuses: Record<string, string> = {
    PROVISIONED: 'Đã cấp tài khoản',
    UNPROVISIONED: 'Chưa cấp tài khoản',
  };
  const filterChips: ActiveFilterChip[] = [];
  if (searchTerm.trim()) filterChips.push({ id: 'search', label: 'Tìm kiếm', value: searchTerm.trim(), onRemove: () => setSearchTerm('') });
  if (typeFilter) filterChips.push({ id: 'type', label: 'Phân loại giáo viên', value: teacherTypes[typeFilter] ?? typeFilter, onRemove: () => setTypeFilter('') });
  if (accountStatusFilter) filterChips.push({ id: 'account-status', label: 'Trạng thái tài khoản', value: accountStatuses[accountStatusFilter] ?? accountStatusFilter, onRemove: () => setAccountStatusFilter('') });

  const columns: Column<Teacher>[] = [
    {
      align: 'left' as const, wrap: true, header: 'Họ và tên giáo viên',
      cell: (item) => (
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-full bg-teal-100 text-teal-800 flex items-center justify-center font-bold text-xs">
            {item.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="font-bold text-text-primary text-xs">{item.name}</div>
            {item.email && <div className="text-text-muted text-[11px]">{item.email}</div>}
          </div>
        </div>
      ),
    },
    {
      align: 'center' as const, wrap: false, header: 'Mã giáo viên',
      cell: (item) => (
        <span className="font-mono text-xs text-text-primary font-semibold bg-surface-muted px-2 py-0.5 rounded border border-border">
          {item.code || '—'}
        </span>
      ),
    },
    {
      align: 'left' as const, wrap: true, header: 'Chương trình dạy',
      cell: (item) => item.teaching_program ? TEACHING_PROGRAM_LABELS[item.teaching_program] : '—',
    },
    {
      align: 'left' as const, wrap: true, header: 'Trình độ giảng dạy',
      accessorKey: 'teaching_level',
      cell: (item) => item.teaching_level || '—',
    },
    {
      align: 'center' as const, wrap: false, header: 'Số điện thoại',
      accessorKey: 'phone',
      cell: (item) => item.phone || '—',
    },
    {
      align: 'left' as const, wrap: true, header: 'Tài khoản đăng nhập',
      cell: (item) => {
        if (item.user) {
          return (
            <div className="flex flex-col gap-0.5">
              <Badge variant="success" size="sm">Đã cấp tài khoản</Badge>
              <span className="text-[11px] text-text-secondary font-mono">{item.user.email}</span>
            </div>
          );
        }
        return (
          <Badge variant="neutral" size="sm">Chưa cấp tài khoản</Badge>
        );
      },
    },
    {
      align: 'center' as const, wrap: false, header: 'Trạng thái',
      cell: (item) => (
        <Badge variant={item.active ? 'success' : 'danger'}>
          {item.active ? 'Đang giảng dạy' : 'Tạm ngừng'}
        </Badge>
      ),
    },
    {
      align: 'center' as const, wrap: false, header: 'Thao tác',
      className: 'text-right',
      cell: (item) => (
        <div className="flex justify-end items-center gap-1.5">
          {!item.user && (
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                openProvisionModal(item);
              }}
              className="text-xs h-7 px-2 text-teal-700 border-teal-300 hover:bg-teal-50"
              title="Cấp tài khoản đăng nhập"
              leftIcon={<Key className="w-3.5 h-3.5" />}
            >
              Cấp TK
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              openModal(item);
            }}
            title="Chỉnh sửa thông tin"
          >
            <EditIcon />
          </Button>
          {isAdmin && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-danger"
              aria-label={`Xóa giáo viên ${item.name}`}
              title="Xóa giáo viên"
              onClick={(e) => {
                e.stopPropagation();
                setDeleteTarget(item);
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Quản lý Giáo viên"
        description="Quản lý danh sách hồ sơ giáo viên giảng dạy và cấp tài khoản đăng nhập vào hệ thống."
        actions={
          <Button
            onClick={() => openModal()}
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-4 h-4" />}
          >
            Thêm giáo viên mới
          </Button>
        }
      />

      <FilterBar
        variant="learning"
        chips={filterChips}
        resultSummary={`${(meta?.total ?? teachers.length).toLocaleString('vi-VN')} giáo viên`}
        onClear={() => {
          setSearchTerm('');
          setTypeFilter('');
          setAccountStatusFilter('');
        }}
      >
        <div className="learning-filter-search">
          <Input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Họ tên, email hoặc mã giáo viên..."
            leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
            aria-label="Tìm theo tên, email hoặc mã giáo viên"
          />
        </div>

        <label className="learning-filter-wide grid gap-1 text-xs font-semibold text-text-secondary">
          Phân loại giáo viên
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text-primary shadow-xs transition focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="">Tất cả phân loại</option>
            {Object.entries(teacherTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>

        <label className="learning-filter-wide grid gap-1 text-xs font-semibold text-text-secondary">
          Trạng thái tài khoản
          <select
            value={accountStatusFilter}
            onChange={(e) => setAccountStatusFilter(e.target.value)}
            className="h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text-primary shadow-xs transition focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(accountStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </FilterBar>

      <DataTable
        columns={columns}
        data={teachers}
        isLoading={loading}
        serverPagination={true}
        page={page}
        pageSize={pageSize}
        total={meta?.total ?? teachers.length}
        onPageChange={setPage}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setPage(1);
        }}
        emptyMessage="Không tìm thấy giáo viên nào phù hợp"
      />

      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !isDeleting && setDeleteTarget(null)}
        title="Xóa giáo viên?"
        size="sm"
        closeOnOutsideClick={!isDeleting}
        footer={
          <>
            <Button type="button" variant="outline" size="sm" autoFocus disabled={isDeleting} onClick={() => setDeleteTarget(null)}>
              Hủy
            </Button>
            <Button type="button" variant="danger" size="sm" isLoading={isDeleting} onClick={() => void handleDelete()}>
              {isDeleting ? 'Đang xóa...' : 'Xác nhận xóa'}
            </Button>
          </>
        }
      >
        {deleteTarget && (
          <p className="break-words text-sm text-text-primary">
            Hồ sơ <strong>{deleteTarget.name}</strong> ({deleteTarget.code}) sẽ bị xóa vĩnh viễn.
          </p>
        )}
      </Modal>

      {/* Modal Thêm / Sửa Hồ sơ Giáo viên */}
      <Modal
        isOpen={isModalOpen}
        onClose={closeModal}
        title={editingTeacher ? 'Chỉnh sửa hồ sơ giáo viên' : 'Thêm hồ sơ giáo viên mới'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-text-secondary mb-1">
              Mã giáo viên <span className="text-text-muted font-normal">(bỏ trống để tự sinh)</span>
            </label>
            <Input
              value={formData.code}
              onChange={(e) => setFormData({ ...formData, code: e.target.value })}
              placeholder="VD: GV33, GV426, GV_MATSUO..."
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-secondary mb-1">
              Họ tên giáo viên <span className="text-red-500">*</span>
            </label>
            <Input
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Nhập họ và tên giáo viên"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-secondary mb-1">
              Email liên hệ <span className="text-text-muted font-normal">(không bắt buộc)</span>
            </label>
            <Input
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="email@example.com"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-secondary mb-1">
              Số điện thoại <span className="text-text-muted font-normal">(không bắt buộc)</span>
            </label>
            <Input
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              placeholder="0912345678"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-secondary mb-1">
              Phân loại giáo viên
            </label>
            <Select
              value={formData.teacher_type}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  teacher_type: e.target.value as 'VIETNAMESE' | 'JAPANESE' | 'OTHER',
                })
              }
              options={[
                { value: 'VIETNAMESE', label: 'Giáo viên Việt' },
                { value: 'JAPANESE', label: 'Giáo viên Bản ngữ' },
                { value: 'OTHER', label: 'Khác' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Chương trình dạy"
              value={formData.teaching_program}
              onChange={(e) => setFormData({
                ...formData,
                teaching_program: e.target.value as TeacherTeachingProgram | '',
              })}
              options={[
                { value: '', label: 'Chưa xác định' },
                ...Object.entries(TEACHING_PROGRAM_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
            <Input
              label="Trình độ giảng dạy"
              value={formData.teaching_level}
              maxLength={191}
              onChange={(e) => setFormData({ ...formData, teaching_level: e.target.value })}
            />
          </div>

          {editingTeacher && (
            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="teacher-active-checkbox"
                checked={formData.active}
                onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                className="w-4 h-4 text-primary rounded border-border-strong"
              />
              <label htmlFor="teacher-active-checkbox" className="text-sm font-medium text-text-secondary">
                Đang còn giảng dạy
              </label>
            </div>
          )}

          <div className="flex justify-end space-x-3 pt-4 border-t">
            <Button type="button" variant="outline" onClick={closeModal}>
              Hủy
            </Button>
            <Button type="submit" variant="primary">
              {editingTeacher ? 'Lưu thay đổi' : 'Tạo hồ sơ'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Cấp tài khoản đăng nhập */}
      <Modal
        isOpen={isProvisionModalOpen}
        onClose={closeProvisionModal}
        title={`Cấp tài khoản đăng nhập cho ${provisioningTeacher?.name || 'Giáo viên'}`}
      >
        <form onSubmit={handleProvisionAccount} className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs p-3 rounded-lg leading-relaxed">
            Giáo viên sẽ sử dụng Email và Mật khẩu dưới đây để đăng nhập vào hệ thống CRM và theo dõi danh sách lớp học của mình.
          </div>

          <div>
            <label className="block text-sm font-medium text-text-secondary mb-1">
              Email đăng nhập <span className="text-red-500">*</span>
            </label>
            <Input
              type="email"
              required
              value={provisionEmail}
              onChange={(e) => setProvisionEmail(e.target.value)}
              placeholder="giaovien@gmail.com"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-secondary mb-1">
              Mật khẩu khởi tạo <span className="text-red-500">*</span>
            </label>
            <Input
              type="text"
              required
              value={provisionPassword}
              onChange={(e) => setProvisionPassword(e.target.value)}
              placeholder="VD: 123456"
            />
            <p className="text-xs text-text-muted mt-1">Mặc định: 123456 (Giáo viên có thể đổi sau khi đăng nhập)</p>
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t">
            <Button type="button" variant="outline" onClick={closeProvisionModal}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" isLoading={isProvisioning} leftIcon={<UserPlus className="w-4 h-4" />}>
              Xác nhận cấp tài khoản
            </Button>
          </div>
        </form>
      </Modal>
    </PageContainer>
  );
};
