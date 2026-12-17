import cron from 'node-cron';
import { createLogger } from '../../shared/logger/logger';
import { sendScheduledHandovers } from './shift-handovers.service';

const log = createLogger('ShiftHandovers');
const tick = () => sendScheduledHandovers().catch((error: Error) => {
  log.error('Handover schedule failed', { error: error.message });
});

export function startShiftHandoverScheduler() {
  void tick();
  return cron.schedule('* * * * *', tick, { timezone: 'Asia/Ho_Chi_Minh', noOverlap: true });
}
