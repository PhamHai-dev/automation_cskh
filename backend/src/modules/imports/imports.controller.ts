import { Request, Response, NextFunction } from 'express';
import { ImportsService } from './imports.service';
import { getKaiwaCvhtSource, isJlptTeacherSyncFlow, SheetSyncService } from './sheet-sync.service';
import { SheetBackupService } from './sheet-backup.service';
import { ImportType } from '@prisma/client';
import { AppError } from '../../middlewares/error.middleware';
import { JlptWorkbookService } from './jlpt-workbook.service';
import { JlptBackupService } from './jlpt-backup.service';
import { kaiwaStudyReportStudentId } from './kaiwa-study-report-source';

export class ImportsController {
  private service: ImportsService;
  private sheetSyncService: SheetSyncService;
  private sheetBackupService: SheetBackupService;
  private jlptWorkbookService: JlptWorkbookService;

  constructor(
    service?: ImportsService,
    sheetSyncService?: SheetSyncService,
    sheetBackupService?: SheetBackupService,
    jlptWorkbookService?: JlptWorkbookService
  ) {
    this.service = service || new ImportsService();
    this.sheetSyncService = sheetSyncService || new SheetSyncService();
    this.sheetBackupService = sheetBackupService || new SheetBackupService(this.sheetSyncService, this.service);
    this.jlptWorkbookService = jlptWorkbookService || new JlptWorkbookService();
  }

  private isAdmin(req: Request) {
    return Boolean(req.user?.roles.includes('ADMIN'));
  }

  private assertJlptSyncAdmin(req: Request, flowType?: unknown, programType?: unknown) {
    if (isJlptTeacherSyncFlow(flowType, programType) && !this.isAdmin(req)) {
      throw new AppError(403, 'Chỉ ADMIN được cấu hình hoặc chạy đồng bộ điểm danh GV JLPT');
    }
  }

  private async assertSheetSyncConfigAccess(req: Request, idOrCode: string, write = true) {
    const config = await this.sheetSyncService.findConfigByIdOrCode(idOrCode);
    this.assertJlptSyncAdmin(req, config.flow_type, config.program_type);
    if (req.user && getKaiwaCvhtSource(config.code)) await this.sheetSyncService.assertKaiwaCvhtSourceScope(config, req.user);
    if (req.user && kaiwaStudyReportStudentId(config.code)) {
      await this.sheetSyncService.assertKaiwaStudyReportSourceScope(config, req.user, write);
    }
    return config;
  }

  upload = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new AppError(400, 'Vui lòng chọn file Excel để upload');
      }

      let importType = req.body.import_type as ImportType | undefined;
      if (!importType) {
        importType = ImportType.WORKBOOK;
      }

      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };

      const assignedCsId = req.body.assigned_cs_id ? parseInt(req.body.assigned_cs_id, 10) : undefined;
      const result = await this.service.uploadFile(actor, req.file, importType, assignedCsId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  preview = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const importId = parseInt(req.params.importId, 10);
      const sheetName = req.query.sheetName as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 10;
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };

      const result = await this.service.getPreview(importId, sheetName, limit, actor);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  saveMapping = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const importId = parseInt(req.params.importId, 10);
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };
      const result = await this.service.saveMapping(importId, req.body, actor);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  validate = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const importId = parseInt(req.params.importId, 10);
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };

      const assignedCsId = req.body.assigned_cs_id ? parseInt(req.body.assigned_cs_id, 10) : undefined;
      const report = await this.service.validate(importId, actor, assignedCsId);
      res.status(200).json(report);
    } catch (err) {
      next(err);
    }
  };

  confirm = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const importId = parseInt(req.params.importId, 10);
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };
      const skipErrors = req.body.skipErrors !== false;
      const createMissingStudents = req.body.createMissingStudents !== false;
      const assignedCsId = req.body.assigned_cs_id ? parseInt(req.body.assigned_cs_id, 10) : undefined;

      const summary = await this.service.confirmImport(importId, actor, skipErrors, createMissingStudents, assignedCsId);
      res.status(200).json(summary);
    } catch (err) {
      next(err);
    }
  };

  getBatch = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const importId = parseInt(req.params.importId, 10);
      const batch = await this.service.getBatch(importId);
      res.status(200).json(batch);
    } catch (err) {
      next(err);
    }
  };

  listBatches = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const result = await this.service.listBatches(limit, offset);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  getErrors = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const importId = parseInt(req.params.importId, 10);
      const download = req.query.download === 'true';

      const result = await this.service.getErrors(importId, download);
      if (download) {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="import_errors_${importId}.xlsx"`);
        return res.send(result);
      }
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  getTemplate = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const type = req.params.type;
      const buffer = await this.service.getTemplate(type);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="template_${type}.xlsx"`);
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  };

  exportStudents = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };
      const buffer = await this.service.exportStudents(actor);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="students_enrollments_export.xlsx"');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  };

  exportAttendance = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };
      const buffer = await this.service.exportAttendance(actor);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="attendance_export.xlsx"');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  };

  listCreateRequests = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };
      const status = req.query.status as any;
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const pageSize = req.query.pageSize ? parseInt(req.query.pageSize as string, 10) : 20;
      const result = await this.service.listCreateRequests(actor, status, page, pageSize);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  getCreateRequest = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };
      const id = parseInt(req.params.id, 10);
      const result = await this.service.getCreateRequest(id, actor);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  approveCreateRequest = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };
      const id = parseInt(req.params.id, 10);
      const dto = {
        version: req.body.version,
        assignedCsId: req.body.assignedCsId,
      };
      const result = await this.service.approveCreateRequest(id, actor, dto);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  rejectCreateRequest = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
        email: user?.email,
        name: user?.name,
      };
      const id = parseInt(req.params.id, 10);
      const dto = {
        version: req.body.version,
        reason: req.body.reason,
      };
      const result = await this.service.rejectCreateRequest(id, actor, dto);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  getSheetSyncConfigs = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await this.sheetSyncService.getConfigs({
        search: req.query.search ? String(req.query.search) : undefined,
        flowType: req.query.flowType ? String(req.query.flowType) : undefined,
        programType: req.query.programType ? String(req.query.programType) : undefined,
        sourceType: req.query.sourceType ? String(req.query.sourceType) : undefined,
        enabled: req.query.enabled !== undefined ? String(req.query.enabled) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        page: req.query.page ? parseInt(String(req.query.page), 10) : undefined,
        pageSize: req.query.pageSize ? parseInt(String(req.query.pageSize), 10) : undefined,
      }, req.user);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  createSheetSyncConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      this.assertJlptSyncAdmin(req, req.body?.flow_type, req.body?.program_type);
      const user = (req as any).user;
      const data = await this.sheetSyncService.createConfig(req.body || {}, user?.id);
      res.status(201).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  bulkPasteSheetSyncLinks = async (req: Request, res: Response, next: NextFunction) => {
    try {
      this.assertJlptSyncAdmin(req, req.body?.flow_type, req.body?.program_type);
      const user = (req as any).user;
      const data = await this.sheetSyncService.bulkPasteLinks(req.body || {}, user?.id, req.user);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  deleteSheetSyncConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = req.params.code;
      await this.assertSheetSyncConfigAccess(req, code);
      const data = await this.sheetSyncService.deleteConfig(code);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  previewSheetSyncByCode = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = req.params.code;
      await this.assertSheetSyncConfigAccess(req, code, false);
      const data = await this.sheetSyncService.previewConfig(code, {
        sync_year: req.body?.sync_year !== undefined ? (req.body.sync_year ? Number(req.body.sync_year) : null) : undefined,
        filter_config: req.body?.filter_config,
        actorId: (req as any).user?.id,
        limit: req.body?.limit ? Number(req.body.limit) : undefined,
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  commitSheetSyncByCode = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = req.params.code;
      await this.assertSheetSyncConfigAccess(req, code);
      const user = (req as any).user;
      const data = await this.sheetSyncService.commitConfigSync(code, {
        previewToken: req.body?.previewToken,
        selectedItemKeys: req.body?.selectedItemKeys,
        sync_year: req.body?.sync_year !== undefined ? (req.body.sync_year ? Number(req.body.sync_year) : null) : undefined,
        filter_config: req.body?.filter_config,
        actorId: user?.id,
        triggerType: 'MANUAL',
        limit: req.body?.limit ? Number(req.body.limit) : undefined,
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  saveServiceAccount = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const serviceAccount = await this.sheetSyncService.saveServiceAccountJson(
        req.body?.service_account_json ?? null,
        user?.id
      );
      res.status(200).json({ data: { serviceAccount }, meta: null });
    } catch (err) {
      next(err);
    }
  };

  updateSheetSyncConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = req.params.code;
      const existing = await this.assertSheetSyncConfigAccess(req, code);
      this.assertJlptSyncAdmin(req, req.body?.flow_type ?? existing.flow_type, existing.program_type);
      const user = (req as any).user;
      const updated = await this.sheetSyncService.updateConfig(code, req.body || {}, user?.id);
      res.status(200).json({ data: updated, meta: null });
    } catch (err) {
      next(err);
    }
  };

  uploadSheetSyncLocalFile = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new AppError(400, 'Vui lòng chọn file Excel (.xlsx) từ máy tính');
      }
      const code = req.params.code;
      await this.assertSheetSyncConfigAccess(req, code);
      const user = (req as any).user;
      const data = await this.sheetSyncService.saveUploadedLocalFile(code, req.file, user?.id);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  syncSheetByCode = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = req.params.code;
      await this.assertSheetSyncConfigAccess(req, code);
      const user = (req as any).user;
      const forceFullSync = Boolean(req.body?.forceFullSync);
      const limit = req.body?.limit ? Number(req.body.limit) : undefined;
      const data = await this.sheetSyncService.syncConfigByCode(code, {
        forceFullSync,
        limit,
        actorId: user?.id,
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  syncAllSheets = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const forceFullSync = Boolean(req.body?.forceFullSync);
      const limit = req.body?.limit ? Number(req.body.limit) : undefined;
      const flowType = req.body?.flowType ? String(req.body.flowType) : undefined;
      this.assertJlptSyncAdmin(req, flowType);
      const data = await this.sheetSyncService.syncAll({
        forceFullSync,
        limit,
        flowType,
        actorId: user?.id,
        actorRoles: user?.roles || [],
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  getSheetBackupConfigs = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
      };
      const data = await this.sheetBackupService.listConfigs(actor);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  getSheetBackupColumnConfig = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await this.sheetBackupService.getColumnConfigWithServiceAccount();
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  updateSheetBackupColumnConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const data = await this.sheetBackupService.saveColumnConfig(req.body || {}, user?.id);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  resetSheetBackupColumnConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const programType = req.body?.programType ? String(req.body.programType) : undefined;
      const data = await this.sheetBackupService.resetColumnConfig(programType, user?.id);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  updateSheetBackupConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        throw new AppError(400, 'id không hợp lệ');
      }
      const user = (req as any).user;
      const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
      const data = await this.sheetBackupService.updateConfig(id, req.body || {}, {
        actorId: user?.id,
        actorRoles: roles,
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  createSheetBackupConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      if (!user?.id || !Array.isArray(user.roles)) throw new AppError(401, 'Cần đăng nhập.');
      const actor = { id: user.id, roles: user.roles as string[] };
      const data = await this.sheetBackupService.createConfig(req.body || {}, actor);
      res.status(201).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  deleteSheetBackupConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        throw new AppError(400, 'id không hợp lệ');
      }
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
      };
      const data = await this.sheetBackupService.deleteConfig(id, actor);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  bulkPasteSheetBackupLinks = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
      };
      const rawText = String(req.body?.raw_text || '');
      const data = await this.sheetBackupService.bulkPasteBackupLinks(rawText, actor);
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  previewJlptBackup = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) throw new AppError(400, 'id không hợp lệ');
      const data = await new JlptBackupService().preview(id, (req as any).user);
      res.json({ data, meta: null });
    } catch (error) { next(error); }
  };

  getJlptBackupLayout = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) throw new AppError(400, 'id không hợp lệ');
      res.json({ data: await new JlptBackupService().getLayout(id, (req as any).user), meta: null });
    } catch (error) { next(error); }
  };

  saveJlptBackupLayout = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) throw new AppError(400, 'id không hợp lệ');
      if (Object.keys(req.body || {}).some(k => !['class_ids', 'owned_ranges'].includes(k))) throw new AppError(400, 'Thuộc tính layout không hợp lệ');
      res.json({ data: await new JlptBackupService().saveLayout(id, req.body, (req as any).user), meta: null });
    } catch (error) { next(error); }
  };

  runSheetBackupForConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        throw new AppError(400, 'id không hợp lệ');
      }
      const user = (req as any).user;
      const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
      const year = req.body?.year === undefined || req.body?.year === null ? undefined : Number(req.body.year);

      const data = await this.sheetBackupService.runBackupForConfig(id, {
        forceFullRewrite: Boolean(req.body?.forceFullRewrite),
        preview_token: typeof req.body?.preview_token === 'string' ? req.body.preview_token : undefined,
        approve_auto_ranges: req.body?.approve_auto_ranges === true,
        year,
        actorId: user?.id,
        actorRoles: roles,
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  runAllSheetBackups = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const forceFullRewrite = Boolean(req.body?.forceFullRewrite);
      const year = req.body?.year === undefined || req.body?.year === null ? undefined : Number(req.body.year);
      const programType = req.body?.programType ? String(req.body.programType) : undefined;
      const data = await this.sheetBackupService.runAllBackups({
        forceFullRewrite,
        year,
        programType,
        actorId: user?.id,
        triggerType: 'MANUAL',
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  getSheetBackupHistory = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user;
      const actor = {
        id: user?.id || 1,
        roles: (user?.roles as string[]) || ['ADMIN'],
      };
      const programType = req.query.programType ? String(req.query.programType) : undefined;
      const status = req.query.status ? String(req.query.status) : undefined;
      const fromDate = req.query.fromDate ? String(req.query.fromDate) : undefined;
      const toDate = req.query.toDate ? String(req.query.toDate) : undefined;
      const pageSize = req.query.pageSize ? parseInt(String(req.query.pageSize), 10) : 25;
      const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
      const data = await this.sheetBackupService.getBackupHistory(actor, {
        programType,
        status,
        fromDate,
        toDate,
        pageSize,
        page,
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  getSheetSyncHistory = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const configId = req.query.configId ? parseInt(String(req.query.configId), 10) : undefined;
      const code = req.query.code ? String(req.query.code) : undefined;
      const flowType = req.query.flowType ? String(req.query.flowType) : undefined;
      const programType = req.query.programType ? String(req.query.programType) : undefined;
      const triggerType = req.query.triggerType ? String(req.query.triggerType) : undefined;
      const status = req.query.status ? String(req.query.status) : undefined;
      const fromDate = req.query.fromDate ? String(req.query.fromDate) : undefined;
      const toDate = req.query.toDate ? String(req.query.toDate) : undefined;
      const search = req.query.search ? String(req.query.search) : undefined;
      const pageSize = req.query.pageSize ? parseInt(String(req.query.pageSize), 10) : 25;
      const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
      const user = req.user!;
      const data = await this.sheetSyncService.getSyncHistory(user, {
        configId,
        code,
        flowType,
        programType,
        triggerType,
        status,
        fromDate,
        toDate,
        search,
        pageSize,
        page,
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  getSheetSyncRunDetail = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const runId = parseInt(req.params.runId, 10);
      if (Number.isNaN(runId)) {
        throw new AppError(400, 'runId không hợp lệ');
      }
      const data = await this.sheetSyncService.getSyncRunDetail(
        runId,
        req.user!,
        {
          action: req.query.action ? String(req.query.action) : undefined,
          status: req.query.status ? String(req.query.status) : undefined,
          search: req.query.search ? String(req.query.search) : undefined,
        },
      );
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  rollbackSheetSyncRun = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const runId = parseInt(req.params.runId, 10);
      if (Number.isNaN(runId)) {
        throw new AppError(400, 'runId không hợp lệ');
      }
      const user = (req as any).user;
      const rawIds = Array.isArray(req.body?.itemIds)
        ? req.body.itemIds
        : Array.isArray(req.body?.changeIds)
        ? req.body.changeIds
        : undefined;
      const data = await this.sheetSyncService.rollbackSyncRun(runId, {
        itemIds: rawIds,
        forceOverwriteConflicts: Boolean(req.body?.forceOverwriteConflicts),
        actorId: user?.id,
      });
      res.status(200).json({ data, meta: null });
    } catch (err) {
      next(err);
    }
  };

  downloadSheetBackup = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        throw new AppError(400, 'id không hợp lệ');
      }
      const user = (req as any).user;
      const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
      const forceRefresh = req.query.refresh === 'true';

      const { absPath, fileName } = await this.sheetBackupService.getBackupFilePath(id, {
        forceRefresh,
        actorId: user?.id,
        actorRoles: roles,
      });

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.sendFile(absPath, (err) => {
        if (err) next(err);
      });
    } catch (err) {
      next(err);
    }
  };
  previewJlptWorkbook = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) throw new AppError(400, 'Vui lòng chọn workbook NKHT JLPT');
      const targetYear = Number(req.body?.target_year);
      const data = await this.jlptWorkbookService.preview(req.file.buffer, targetYear, req.user!);
      res.status(200).json({ data, meta: null });
    } catch (error) { next(error); }
  };

  confirmJlptWorkbook = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) throw new AppError(400, 'Vui lòng chọn workbook NKHT JLPT');
      const parseMap = (value: unknown, label: string) => {
        if (typeof value !== 'string') throw new AppError(400, `${label} phải là JSON object`);
        try { const parsed = JSON.parse(value); if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error(); return parsed; }
        catch { throw new AppError(400, `${label} không phải JSON object hợp lệ`); }
      };
      const data = await this.jlptWorkbookService.confirm(
        req.file.buffer,
        Number(req.body?.target_year),
        String(req.body?.preview_token || ''),
        parseMap(req.body?.conflict_actions, 'conflict_actions'),
        parseMap(req.body?.normalization_resolutions, 'normalization_resolutions'),
        req.user!,
        req.file.originalname,
      );
      res.status(200).json({ data, meta: null });
    } catch (error) { next(error); }
  };

  exportJlptWorkbook = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parseIds = (value: unknown) => String(value || '').split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0);
      const result = await this.jlptWorkbookService.exportWorkbook(Number(req.query.year), parseIds(req.query.teacher_ids), parseIds(req.query.class_ids), req.user!);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="jlpt_nkht_${req.query.year}.xlsx"`);
      if (result.warnings.length) res.setHeader('X-JLPT-Export-Warnings', encodeURIComponent(result.warnings.join(' | ')));
      res.send(result.buffer);
    } catch (error) { next(error); }
  };

  listJlptNormalizationTasks = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await this.jlptWorkbookService.listTasks(req.user!, {
        page: req.query.page ? Number(req.query.page) : undefined,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        issueType: req.query.issue_type ? String(req.query.issue_type) : undefined,
        runId: req.query.run_id ? Number(req.query.run_id) : undefined,
        classId: req.query.class_id ? Number(req.query.class_id) : undefined,
      });
      res.status(200).json({ data, meta: null });
    } catch (error) { next(error); }
  };

  resolveJlptNormalizationTask = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await this.jlptWorkbookService.resolveTask(Number(req.params.taskId), req.body || {}, req.user!);
      res.status(200).json({ data, meta: null });
    } catch (error) { next(error); }
  };

  rejectJlptNormalizationTask = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await this.jlptWorkbookService.rejectTask(Number(req.params.taskId), String(req.body?.reason || ''), req.user!, req.body?.review_token);
      res.status(200).json({ data, meta: null });
    } catch (error) { next(error); }
  };
}
