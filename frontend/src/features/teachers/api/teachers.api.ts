import { apiClient } from '../../../api/client';
import { PaginatedMeta, PaginatedResponse, normalizePaginatedResponse } from '../../../api/pagination.types';
import {
  Teacher,
  CreateTeacherDTO,
  UpdateTeacherDTO,
  UpdateMyTeacherProfileDTO,
  ProvisionAccountDTO,
} from '../types/teachers.types';

export type { PaginatedMeta, PaginatedResponse };

export interface TeachersListParams {
  page?: number;
  pageSize?: number;
  search?: string;
  teacher_type?: string;
  account_status?: string;
  active?: boolean;
}

export const teachersApi = {
  list: async (params?: TeachersListParams, signal?: AbortSignal): Promise<Teacher[]> => {
    const res = await apiClient.get('/teachers', { params, signal });
    return res.data.data;
  },

  listPaginated: async (
    params?: TeachersListParams,
    signal?: AbortSignal
  ): Promise<PaginatedResponse<Teacher>> => {
    const res = await apiClient.get('/teachers', { params, signal });
    return normalizePaginatedResponse<Teacher>(res.data, params);
  },

  listForLookup: async (active: boolean | undefined, signal?: AbortSignal): Promise<Teacher[]> => {
    const pageSize = 100;
    const firstPage = await teachersApi.listPaginated({ active, page: 1, pageSize }, signal);
    const teachers = [...firstPage.data];
    for (let page = 2; page <= firstPage.meta.totalPages; page += 1) {
      const result = await teachersApi.listPaginated({ active, page, pageSize }, signal);
      teachers.push(...result.data);
    }
    return teachers;
  },

  get: async (id: number, signal?: AbortSignal): Promise<Teacher> => {
    const res = await apiClient.get(`/teachers/${id}`, { signal });
    return res.data.data;
  },

  getMyProfile: async (signal?: AbortSignal): Promise<Teacher> => {
    const res = await apiClient.get('/teachers/me', { signal });
    return res.data.data;
  },

  updateMyProfile: async (data: UpdateMyTeacherProfileDTO): Promise<Teacher> => {
    const res = await apiClient.patch('/teachers/me', data);
    return res.data.data;
  },

  create: async (data: CreateTeacherDTO): Promise<Teacher> => {
    const res = await apiClient.post('/teachers', data);
    return res.data.data;
  },

  update: async (id: number, data: UpdateTeacherDTO): Promise<Teacher> => {
    const res = await apiClient.patch(`/teachers/${id}`, data);
    return res.data.data;
  },

  remove: async (id: number): Promise<void> => {
    await apiClient.delete(`/teachers/${id}`);
  },

  provisionAccount: async (id: number, data: ProvisionAccountDTO): Promise<Teacher> => {
    const res = await apiClient.post(`/teachers/${id}/account`, data);
    return res.data.data;
  },
};
