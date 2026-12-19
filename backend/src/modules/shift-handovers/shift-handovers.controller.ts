import type { NextFunction, Request, Response } from 'express';
import { z, ZodError } from 'zod';
import { AppError } from '../../middlewares/error.middleware';
import * as service from './shift-handovers.service';
import { commitHandoverImport, previewHandoverImport } from './shift-handovers.import';
import { dailyShiftInput, deleteInput, identifier, itemChange, lookupInput, newItem, sendInput, shiftInput, workDate } from './shift-handovers.schema';

function endpoint(handler: (req: Request) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(status).json({ data: await handler(req) });
    } catch (error) {
      if (error instanceof ZodError) return next(new AppError(400, error.issues[0].message));
      next(error);
    }
  };
}

function file(req: Request) {
  if (!req.file?.originalname.toLowerCase().endsWith('.xlsx')) throw new AppError(400, 'Vui lòng chọn file .xlsx');
  return req.file.buffer;
}

export const list = endpoint(req => service.listHandovers(workDate.parse(req.query.date), req.user!));
export const getSettings = endpoint(() => service.getDailySettings());
export const putSettings = endpoint(req => service.configureDailySettings(dailyShiftInput.parse(req.body), req.user!));
export const configure = endpoint(req => service.configureShift(workDate.parse(req.params.date), shiftInput.parse(req.body), req.user!));
export const create = endpoint(req => service.createHandover(newItem.parse(req.body), req.user!), 201);
export const update = endpoint(req => service.updateHandover(identifier.parse(req.params.id), itemChange.parse(req.body), req.user!));
export const deleteHandover = endpoint(req => service.deleteHandover(identifier.parse(req.params.id), deleteInput.parse(req.body).version, req.user!));
export const send = endpoint(req => service.sendHandovers(sendInput.parse(req.body).ids, req.user!));
export const close = endpoint(req => service.closeHandover(workDate.parse(req.params.date), req.user!));
export const lookup = endpoint(req => {
  const input = lookupInput.parse(req.query);
  return service.lookupHandovers(req.user!, input.search);
});
export const preview = endpoint(req => previewHandoverImport(file(req)));
export const commit = endpoint(req => {
  let selected: unknown;
  try {
    selected = JSON.parse(req.body.selected);
  } catch {
    throw new AppError(400, 'Danh sách dòng đã chọn không hợp lệ');
  }
  return commitHandoverImport(
    file(req),
    z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(2000).parse(selected), req.user!.id,
  );
});
