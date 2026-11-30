/**
 * line-personal.adapter.ts — Personal Account Adapter using `@evex/linejs`.
 *
 * Hardened Features:
 *   - QR Login with E2EE Letter Sealing 6-digit PIN handshake (`qrcall` -> `pincall` -> `update:authtoken` / `update:qrcert`)
 *   - AuthToken + E2EE Keychain resume from AES-256-GCM encrypted session
 *   - Per-Account Proxy Isolation via `undici.ProxyAgent` custom `fetch` (pins Thrift `/S4` and HTTP/2 LEGY `/P5` traffic without mutating global `process.env.HTTP_PROXY`)
 *   - Epoch Guard & `AbortController` teardown (kills orphaned `listen({ talk: true, signal })` loops on reconnect/disconnect)
 *   - Debounced (2000ms) `reqseq` & E2EE Keychain persistence to `LineAccount.encrypted_session_data`
 *   - Human-like read receipt (`sendChatChecked`) + typing jitter (`150ms–450ms`) + `TalkException` code 35/8/14/107 detection
 *   - Circuit breaker (>5 disconnects within 5 minutes -> `disconnect_reason = 'circuit_breaker'`)
 */

import { createLogger } from '../../shared/logger/logger';
import { encryptJson } from '../../shared/crypto/aes-gcm';
import { lineRepository } from './line-repository';
import {
  emitLineQr,
  emitLinePin,
  emitLineStatus,
  emitLineMessage,
} from './line-socket';
import type { LinePersonalSessionData } from './types/line.types';
import type { LineSendResult } from './line-dispatcher.contract';
import { runStudentCareGroupAutoSync } from '../zalo/student-care-group.contract';
import QRCode from 'qrcode';

const log = createLogger('LinePersonalAdapter');

const CIRCUIT_BREAKER_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const CIRCUIT_BREAKER_THRESHOLD = 5; // >5 disconnects in 5 minutes trips circuit breaker
const STORAGE_PERSIST_DEBOUNCE_MS = 2000;

/**
 * Create a per-account custom `fetch` bound to `proxyUrl` via `undici.ProxyAgent`.
 * Use Node's native fetch: the SDK passes native Request objects, which
 * undici.fetch rejects because its Request class has a different brand.
 */
export function createProxyFetch(
  proxyUrl?: string | null,
  signal?: AbortSignal,
): ((input: any, init?: any) => Promise<any>) | undefined {
  if (!proxyUrl || !proxyUrl.trim()) return undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ProxyAgent } = require('undici');
    const dispatcher = new ProxyAgent({ uri: proxyUrl.trim(), allowH2: true, requestTls: { allowH2: true } });
    signal?.addEventListener('abort', () => {
      void dispatcher.destroy().catch(() => undefined);
    }, { once: true });
    return (input: any, init?: any) => {
      return globalThis.fetch(input, { ...(init ?? {}), dispatcher } as any);
    };
  } catch (err) {
    log.warn('[LinePersonalAdapter] Failed to initialize undici.ProxyAgent; falling back to default fetch', {
      error: String(err),
    });
    return undefined;
  }
}

/**
 * Extract LINE Thrift `TalkException` numeric code if present on thrown error.
 */
function extractTalkExceptionCode(err: any): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  if (typeof err.code === 'number') return err.code;
  if (typeof err.errorCode === 'number') return err.errorCode;
  if (typeof err.data?.code === 'number') return err.data.code;
  if (typeof err.cause?.code === 'number') return err.cause.code;
  const msg = String(err.message ?? '');
  const match = msg.match(/\bcode[:=\s]+(\d+)\b/i);
  if (match) return Number(match[1]);
  return undefined;
}

/**
 * In-memory key-value storage compatible with `@evex/linejs` BaseStorage
 * so E2EE Letter Sealing keys (`e2eeKeys`, `qrCert`, `reqseq`, etc.) are captured and
 * persisted into `LineAccount.encrypted_session_data`.
 */
export class MemoryLineStorage {
  private store: Record<string, any>;
  private onMutate?: (snapshot: Record<string, any>, mutatedKey?: string) => void;

  constructor(
    initial?: Record<string, any>,
    onMutate?: (snapshot: Record<string, any>, mutatedKey?: string) => void,
  ) {
    this.store = { ...(initial ?? {}) };
    this.onMutate = onMutate;
  }

  public async set(key: string, value: any): Promise<void> {
    this.store[key] = value;
    this.onMutate?.(this.getSnapshot(), key);
  }

  public async get(key: string): Promise<any> {
    return this.store[key];
  }

  public async delete(key: string): Promise<void> {
    delete this.store[key];
    this.onMutate?.(this.getSnapshot(), key);
  }

  public async clear(): Promise<void> {
    this.store = {};
    this.onMutate?.(this.getSnapshot());
  }

  public getSnapshot(): Record<string, any> {
    return { ...this.store };
  }
}

export class LinePersonalAdapter {
  public readonly accountId: number;
  public proxyUrl: string | null;
  public client: any = null;
  public storage: MemoryLineStorage;
  public sessionData: LinePersonalSessionData;
  public isListening = false;
  public epoch = 0;
  public disconnectHistory: number[] = [];
  public circuitBroken = false;

  private abortController: AbortController | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private lastInboundMsgIdByThread = new Map<string, string>();
  private cancelQrWaiter: (() => void) | null = null;

  constructor(
    accountId: number,
    initialSession?: Partial<LinePersonalSessionData>,
    proxyUrl?: string | null,
  ) {
    this.accountId = accountId;
    this.proxyUrl = proxyUrl ?? null;
    this.sessionData = {
      mode: 'PERSONAL',
      authToken: initialSession?.authToken ?? '',
      refreshToken: initialSession?.refreshToken,
      qrCert: initialSession?.qrCert,
      e2eeKeychain: initialSession?.e2eeKeychain ?? {},
      device: initialSession?.device ?? 'DESKTOPWIN',
    };

    this.storage = new MemoryLineStorage(this.sessionData.e2eeKeychain, (snapshot) => {
      this.sessionData.e2eeKeychain = snapshot;
      this.scheduleSessionPersistence();
    });
  }

  public setProxyUrl(proxyUrl: string | null): void {
    this.proxyUrl = proxyUrl;
  }

  /**
   * Debounced (2000ms) persistence of `sessionData` (including `reqseq` and E2EE keys)
   * into `LineAccount.encrypted_session_data`.
   */
  public scheduleSessionPersistence(): void {
    if (!this.sessionData.authToken) return;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
    }
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushSessionPersistence();
    }, STORAGE_PERSIST_DEBOUNCE_MS);
    if (typeof (this.persistTimer as any)?.unref === 'function') {
      (this.persistTimer as any).unref();
    }
  }

  public async flushSessionPersistence(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.sessionData.authToken) return;
    try {
      this.sessionData.e2eeKeychain = this.storage.getSnapshot();
      await lineRepository.updateAccount(this.accountId, {
        encrypted_session_data: encryptJson(this.sessionData),
        session_epoch: this.epoch,
      });
    } catch (err) {
      log.warn(`[LinePersonalAdapter] Failed to flush session persistence for account ${this.accountId}`, {
        error: String(err),
      });
    }
  }

  /**
   * Prepare a new connection epoch, aborting any previous polling listener.
   */
  private advanceEpoch(): { epoch: number; signal: AbortSignal } {
    this.cancelQrWaiter?.();
    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch {
        // ignore
      }
    }
    this.isListening = false;
    this.epoch += 1;
    this.abortController = new AbortController();
    return { epoch: this.epoch, signal: this.abortController.signal };
  }

  /**
   * Record a disconnect event and trip circuit breaker if >5 disconnects occur within 5 minutes.
   */
  public async recordDisconnectEvent(reason = 'stream_disconnected'): Promise<boolean> {
    const now = Date.now();
    this.disconnectHistory = this.disconnectHistory.filter(
      (ts) => now - ts < CIRCUIT_BREAKER_WINDOW_MS,
    );
    this.disconnectHistory.push(now);

    if (this.disconnectHistory.length > CIRCUIT_BREAKER_THRESHOLD) {
      this.circuitBroken = true;
      this.disconnect();
      log.error(
        `[LinePersonalAdapter] Circuit breaker tripped for account ${this.accountId} (>5 disconnects in 5m)`,
      );
      await lineRepository
        .updateAccount(this.accountId, {
          status: 'NOT_LOGGED_IN',
          disconnect_reason: 'circuit_breaker',
          disconnected_at: new Date(),
          last_sync_error: `Circuit breaker: ${this.disconnectHistory.length} lần ngắt kết nối trong 5 phút`,
        })
        .catch(() => undefined);

      emitLineStatus({
        accountId: this.accountId,
        accountType: 'PERSONAL',
        status: 'NOT_LOGGED_IN',
        disconnectReason: 'circuit_breaker',
        timestamp: new Date().toISOString(),
      });
      return true;
    }

    if (reason) {
      await lineRepository
        .updateAccount(this.accountId, {
          disconnect_reason: reason,
          disconnected_at: new Date(),
        })
        .catch(() => undefined);
    }
    return false;
  }

  private async loadLineJs(): Promise<any> {
    // @evex/linejs is an ESM-only package ("type": "module").
    // Use dynamic import via Function constructor so TypeScript ("module": "commonjs")
    // preserves native ESM import() at runtime in Node.js 22.
    const dynamicImport = new Function('specifier', 'return import(specifier)');
    return dynamicImport('@evex/linejs');
  }

  private buildInitOptions(): Record<string, any> {
    const signal = this.abortController?.signal;
    const customProxyFetch = createProxyFetch(this.proxyUrl, signal);
    // A custom SDK fetch also handles /PUSH, which requires HTTP/2. Keep
    // dispatchers scoped to this connection instead of changing global fetch.
    const { Agent } = require('undici');
    const dispatcher = customProxyFetch ? undefined : new Agent({ allowH2: true });
    signal?.addEventListener('abort', () => {
      void dispatcher?.destroy().catch(() => undefined);
    }, { once: true });
    const transport = customProxyFetch ?? globalThis.fetch;
    return {
      device: (this.sessionData.device as any) || 'DESKTOPWIN',
      storage: this.storage as any,
      // LINE's /enc gateway currently rejects valid requests with empty 404s
      // (linejs #280). Use the standard HTTPS Thrift endpoint for QR, saved
      // sessions and subsequent Talk calls. Letter Sealing stays enabled.
      legy: { encrypted: false },
      fetch: async (input: any, init?: any) => {
        const requestSignal = init?.signal ?? input?.signal;
        const response = await transport(input, { ...init,
          ...(dispatcher ? { dispatcher } : {}),
          signal: signal && requestSignal ? AbortSignal.any([signal, requestSignal]) : signal ?? requestSignal,
        });
        if (!response.ok) {
          // Never log headers, body, query, QR secrets or access tokens.
          const path = new URL(typeof input === 'string' ? input : input.url).pathname;
          log.warn('LINE HTTP request failed', { accountId: this.accountId, path, status: response.status });
        }
        return response;
      },
    };
  }

  /**
   * Start interactive QR Code + 6-digit PIN E2EE login for a Personal LINE account.
   */
  async startQrLogin(): Promise<{ qrUrl?: string; pinCode?: string; status: string }> {
    this.circuitBroken = false;
    this.disconnectHistory = [];
    const { epoch } = this.advanceEpoch();
    this.client = null;
    await lineRepository.updateAccount(this.accountId, {
      status: 'QR_PENDING', qr_code: null, pin_code: null, last_sync_error: null,
    });
    if (this.epoch !== epoch) throw new Error('Phiên tạo QR đã được thay thế hoặc hủy.');
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error, qrUrl?: string, pinCode?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.cancelQrWaiter = null;
        if (error) reject(error);
        else resolve({ qrUrl, pinCode, status: pinCode ? 'PIN_REQUIRED' : 'QR_PENDING' });
      };
      const timer = setTimeout(() => {
        // Cancel the epoch so a late provider callback cannot revive an expired attempt.
        finish(Object.assign(new Error('Không lấy được mã QR LINE sau 20 giây. Vui lòng thử lại.'), { statusCode: 504 }));
        if (this.epoch === epoch) {
          this.disconnect();
          void lineRepository.updateAccount(this.accountId, { status: 'NOT_LOGGED_IN', qr_code: null, pin_code: null,
            disconnect_reason: 'qr_login_failed', last_sync_error: 'Hết thời gian khởi tạo QR LINE.' }).catch(() => undefined);
        }
      }, 20_000);
      this.cancelQrWaiter = () => finish(new Error('Phiên tạo QR đã được thay thế hoặc hủy.'));
      void this.runQrLoginFlow(epoch, {
        onQr: (_qrUrl, qrDataUri) => finish(undefined, qrDataUri),
        onPin: (pin) => finish(undefined, undefined, pin),
        onError: (error) => finish(error),
      });
    });
  }

  private async runQrLoginFlow(
    runEpoch: number,
    callbacks?: {
      onQr?: (qrUrl: string, qrDataUri: string) => void;
      onPin?: (pin: string) => void;
      onError?: (error: Error) => void;
    },
  ): Promise<void> {
    try {
      const linejs = await this.loadLineJs();
      const loginFn = linejs.loginWithQR ?? linejs.loginWithQrCode;

      if (typeof loginFn !== 'function') {
        throw new Error('@evex/linejs loginWithQR not available');
      }

      const handleQrUrl = async (qrUrl: string) => {
        if (this.epoch !== runEpoch) return;
        const qrDataUri = await QRCode.toDataURL(qrUrl, { width: 280, margin: 4 });
        if (this.epoch !== runEpoch) return;
        await lineRepository.updateAccount(this.accountId, {
          status: 'QR_PENDING',
          qr_code: qrDataUri,
          pin_code: null,
          qr_pending_at: new Date(),
          session_epoch: runEpoch,
        });
        if (this.epoch !== runEpoch) return;
        emitLineQr({
          accountId: this.accountId,
          qrUrl,
          qrCodeDataUri: qrDataUri,
          status: 'QR_PENDING',
          timestamp: new Date().toISOString(),
        });
        callbacks?.onQr?.(qrUrl, qrDataUri);
      };

      const handlePinCode = async (pin: string) => {
        if (this.epoch !== runEpoch) return;
        await lineRepository.updateAccount(this.accountId, {
          status: 'PIN_REQUIRED',
          pin_code: pin,
          session_epoch: runEpoch,
        });
        if (this.epoch !== runEpoch) return;
        emitLinePin({
          accountId: this.accountId,
          pinCode: pin,
          status: 'PIN_REQUIRED',
          timestamp: new Date().toISOString(),
        });
        callbacks?.onPin?.(pin);
      };

      // The SDK emits QR/PIN synchronously and does not await async callbacks.
      // Race callback persistence errors against login to avoid unhandled rejections.
      let rejectCallback: (error: unknown) => void = () => {};
      const callbackFailure = new Promise<never>((_resolve, reject) => { rejectCallback = reject; });
      const safeCallback = (handler: (value: string) => Promise<void>) => (value: string) => {
        void handler(value).catch(rejectCallback);
      };
      const client = await Promise.race([loginFn(
        {
          onReceiveQRUrl: safeCallback(handleQrUrl),
          onReceiveQrUrl: safeCallback(handleQrUrl),
          onPincodeRequest: safeCallback(handlePinCode),
          onReceivePinCode: safeCallback(handlePinCode),
        },
        this.buildInitOptions(),
      ), callbackFailure]);

      if (this.epoch !== runEpoch) return;
      await this.finalizeConnectedClient(client, runEpoch);
    } catch (err: any) {
      if (this.epoch !== runEpoch) return;
      callbacks?.onError?.(Object.assign(new Error('Không thể tạo hoặc xác thực QR LINE. Vui lòng thử lại.'), { statusCode: 502 }));
      this.disconnect();
      log.error(`[LinePersonalAdapter] QR login failed for account ${this.accountId}`, {
        error: err?.message ?? String(err),
      });
      await lineRepository
        .updateAccount(this.accountId, {
          status: 'NOT_LOGGED_IN',
          qr_code: null,
          pin_code: null,
          disconnect_reason: 'qr_login_failed',
          last_sync_error: err?.message ?? String(err),
        })
        .catch(() => undefined);

      emitLineStatus({
        accountId: this.accountId,
        accountType: 'PERSONAL',
        status: 'NOT_LOGGED_IN',
        disconnectReason: err?.message ?? 'QR login failed',
        timestamp: new Date().toISOString(),
      });
    }
  }

  /**
   * Reconnect using a previously saved authToken & E2EE keychain.
   */
  async connectWithSavedSession(): Promise<boolean> {
    if (!this.sessionData.authToken || this.circuitBroken) return false;
    const { epoch: runEpoch } = this.advanceEpoch();

    try {
      const linejs = await this.loadLineJs();
      const loginWithAuthToken = linejs.loginWithAuthToken;
      if (typeof loginWithAuthToken !== 'function') {
        throw new Error('@evex/linejs loginWithAuthToken not available');
      }

      const client = await loginWithAuthToken(
        this.sessionData.authToken,
        this.buildInitOptions(),
      );

      if (this.epoch !== runEpoch) return false;
      await this.finalizeConnectedClient(client, runEpoch);
      return true;
    } catch (err: any) {
      if (this.epoch !== runEpoch) return false;
      log.warn(`[LinePersonalAdapter] Reconnect failed for account ${this.accountId}`, {
        error: err?.message ?? String(err),
      });
      await this.handleTalkExceptionOrDisconnect(err);
      return false;
    }
  }

  private async finalizeConnectedClient(client: any, runEpoch = this.epoch): Promise<void> {
    if (this.epoch !== runEpoch) return;
    this.client = client;
    const authToken = client?.authToken || this.sessionData.authToken;
    this.sessionData.authToken = authToken;
    this.sessionData.e2eeKeychain = this.storage.getSnapshot();

    let mid: string | null = null;
    let displayName: string | null = null;
    let pictureUrl: string | null = null;

    try {
      const profile =
        (await client.getMyProfile?.()) ?? (await client.base?.talk?.getProfile?.());
      mid = profile?.mid ?? null;
      displayName = profile?.displayName ?? null;
      pictureUrl = profile?.pictureStatus
        ? `https://obs.line-scdn.net/${profile.pictureStatus}`
        : null;
    } catch (err) {
      log.warn(`[LinePersonalAdapter] getProfile failed after login for account ${this.accountId}`, {
        error: String(err),
      });
    }

    const encrypted = encryptJson(this.sessionData);
    const now = new Date();

    const existingAccount = await lineRepository.findAccountById(this.accountId);
    if (this.epoch !== runEpoch) return;
    // The setup name is a placeholder until LINE returns its own profile.
    const profileDisplayName = displayName?.trim() || existingAccount?.display_name || null;

    const updated = await lineRepository.updateAccount(this.accountId, {
      status: 'ACTIVE',
      ...(mid ? { line_mid: mid } : {}),
      ...(profileDisplayName ? { display_name: profileDisplayName } : {}),
      ...(pictureUrl ? { avatar_url: pictureUrl } : {}),
      encrypted_session_data: encrypted,
      qr_code: null,
      pin_code: null,
      last_connected_at: now,
      last_login_at: now,
      last_active_at: now,
      disconnect_reason: null,
      last_sync_error: null,
      session_epoch: runEpoch,
    });

    emitLineStatus({
      accountId: this.accountId,
      accountType: 'PERSONAL',
      status: 'ACTIVE',
      displayName: updated.display_name,
      lineMid: updated.line_mid,
      avatarUrl: updated.avatar_url,
      timestamp: now.toISOString(),
    });

    this.startPollingListener(runEpoch);
    void Promise.all([
      this.syncFriends().catch(() => undefined),
      this.syncGroups().catch(() => undefined),
    ]).then(() => {
      void runStudentCareGroupAutoSync({
        triggeredBy: 'login',
        lineAccountId: this.accountId,
        refreshLiveGroups: false,
      }).catch(() => undefined);
    });
  }

  public startPollingListener(listenerEpoch = this.epoch): void {
    if (!this.client || this.isListening) return;
    this.isListening = true;

    if (!this.abortController || this.abortController.signal.aborted) {
      this.abortController = new AbortController();
    }
    const signal = this.abortController.signal;
    let streamFailed = false;
    const handleStreamFailure = async (error: unknown) => {
      if (streamFailed || this.epoch !== listenerEpoch || signal.aborted) return;
      streamFailed = true;
      log.warn('LINE receiving stream stopped', { accountId: this.accountId });
      this.disconnect();
      const code = extractTalkExceptionCode(error);
      if (code === 8 || code === 14 || code === 107) {
        await this.handleTalkExceptionOrDisconnect(error).catch(() => undefined);
      } else {
        const broken = await this.recordDisconnectEvent('stream_disconnected');
        if (!broken) {
          await lineRepository.updateAccount(this.accountId, { status: 'NOT_LOGGED_IN' }).catch(() => undefined);
          emitLineStatus({ accountId: this.accountId, accountType: 'PERSONAL', status: 'NOT_LOGGED_IN',
            disconnectReason: 'stream_disconnected', timestamp: new Date().toISOString() });
        }
      }
    };

    try {
      const onSdkLog = (entry: { type?: string; data?: { error?: unknown } }) => {
        if (entry?.type === 'LegyPusherError') void handleStreamFailure(entry.data?.error);
      };
      this.client.base?.on?.('log', onSdkLog);
      signal.addEventListener('abort', () => this.client?.base?.off?.('log', onSdkLog), { once: true });
      const sessionEvents = this.client.base?.on ? this.client.base : this.client;
      sessionEvents.on?.('update:authtoken', async (newToken: string) => {
        if (this.epoch !== listenerEpoch) return;
        this.sessionData.authToken = newToken;
        this.sessionData.e2eeKeychain = this.storage.getSnapshot();
        await lineRepository
          .updateAccount(this.accountId, {
            encrypted_session_data: encryptJson(this.sessionData),
            session_epoch: this.epoch,
          })
          .catch(() => undefined);
      });

      sessionEvents.on?.('update:qrcert', async (qrCert: string) => {
        if (this.epoch !== listenerEpoch) return;
        this.sessionData.qrCert = qrCert;
        this.scheduleSessionPersistence();
      });

      this.client.on?.('message', async (msg: any) => {
        if (this.epoch !== listenerEpoch) return;
        try {
          const raw = msg?.raw ?? msg;
          const from = typeof msg?.from === 'object' ? msg.from.id : raw?.from;
          const to = typeof msg?.to === 'object' ? msg.to.id : raw?.to;
          const toType = msg?.to?.type ?? raw?.toType;
          const isGroup = ['GROUP', 'ROOM', 1, 2].includes(toType) || /^[cr]/.test(String(to ?? ''));
          const isSelf = Boolean(msg?.isMyMessage);
          const externalThreadId = String(isGroup || isSelf ? to ?? '' : from ?? '');
          const lineMsgId = String(raw?.id ?? '');
          if (!externalThreadId || !lineMsgId) return;
          const contentType = raw?.contentType && raw.contentType !== 'NONE' ? String(raw.contentType).toLowerCase() : 'text';
          const text = String(msg?.text ?? raw?.text ?? `[${contentType.toUpperCase()}]`);
          const senderUid = String(from ?? '');
          const timestamp = raw?.createdTime ? new Date(Number(raw.createdTime)) : new Date();

          if (!isSelf) {
            this.lastInboundMsgIdByThread.set(externalThreadId, lineMsgId);
          }

          const conv = await lineRepository.upsertConversation({
            line_account_id: this.accountId,
            external_thread_id: externalThreadId,
            thread_type: isGroup ? 'group' : 'user',
            last_message_at: timestamp,
            incrementUnread: !isSelf,
            is_replied: isSelf,
          });

          const saved = await lineRepository.saveMessage({
            conversation_id: conv.id,
            line_msg_id: lineMsgId,
            sender_uid: senderUid,
            sender_type: isSelf ? 'self' : 'other',
            content: text,
            content_type: contentType,
            is_self: isSelf,
            sent_via: 'user',
            timestamp,
          });

          emitLineMessage({
            accountId: this.accountId,
            conversationId: conv.id,
            externalThreadId,
            threadType: isGroup ? 'group' : 'user',
            message: {
              id: saved.id,
              lineMsgId: saved.line_msg_id,
              senderUid: saved.sender_uid,
              senderName: saved.sender_name,
              senderType: isSelf ? 'self' : 'other',
              content: saved.content,
              contentType: saved.content_type,
              isSelf: saved.is_self,
              sentVia: saved.sent_via,
              timestamp: saved.timestamp.toISOString(),
            },
          });
        } catch (err) {
          log.warn(`[LinePersonalAdapter] message listener error on account ${this.accountId}`, {
            error: String(err),
          });
        }
      });

      if (typeof this.client.listen === 'function') {
        void Promise.resolve(this.client.listen({ talk: true, signal })).catch(handleStreamFailure);
      }
    } catch (err) {
      this.isListening = false;
      log.warn(`[LinePersonalAdapter] Failed to attach polling listener`, { error: String(err) });
    }
  }

  /**
   * Inspect LINE `TalkException` codes and update account status or throw descriptive error:
   *   - `code === 35` (`ABUSE_BLOCK`): throw descriptive Vietnamese error
   *   - `code === 8 || code === 14`: mark account `EXPIRED`
   *   - `code === 107`: mark account `BANNED`
   */
  private async handleTalkExceptionOrDisconnect(err: any): Promise<never> {
    const code = extractTalkExceptionCode(err);

    if (code === 35) {
      log.error(
        `[LinePersonalAdapter] LINE TalkException Code 35 (ABUSE_BLOCK) on account ${this.accountId}`,
        { error: err?.message ?? String(err) },
      );
      const abuseErr: any = new Error(
        'LINE chặn tạm thời thao tác do giới hạn chống spam (Code 35 ABUSE_BLOCK)',
      );
      abuseErr.statusCode = 429;
      abuseErr.code = 35;
      throw abuseErr;
    }

    if (code === 8 || code === 14) {
      log.warn(
        `[LinePersonalAdapter] LINE TalkException Code ${code} (AUTH EXPIRED) on account ${this.accountId}`,
      );
      this.disconnect();
      await lineRepository
        .updateAccount(this.accountId, {
          status: 'EXPIRED',
          disconnect_reason: `talk_exception_${code}`,
          disconnected_at: new Date(),
        })
        .catch(() => undefined);

      emitLineStatus({
        accountId: this.accountId,
        accountType: 'PERSONAL',
        status: 'EXPIRED',
        disconnectReason: `talk_exception_${code}`,
        timestamp: new Date().toISOString(),
      });
      throw err;
    }

    if (code === 107) {
      log.error(
        `[LinePersonalAdapter] LINE TalkException Code 107 (BANNED) on account ${this.accountId}`,
      );
      this.disconnect();
      await lineRepository
        .updateAccount(this.accountId, {
          status: 'BANNED',
          disconnect_reason: 'talk_exception_107_banned',
          disconnected_at: new Date(),
        })
        .catch(() => undefined);

      emitLineStatus({
        accountId: this.accountId,
        accountType: 'PERSONAL',
        status: 'BANNED',
        disconnectReason: 'talk_exception_107_banned',
        timestamp: new Date().toISOString(),
      });
      throw err;
    }

    await lineRepository
      .updateAccount(this.accountId, {
        status: 'EXPIRED',
        disconnect_reason: 'token_expired',
        disconnected_at: new Date(),
      })
      .catch(() => undefined);
    throw err;
  }

  private async handleTalkOperationError(err: any): Promise<never> {
    const code = extractTalkExceptionCode(err);
    if (code === 35 || code === 8 || code === 14 || code === 107) {
      return this.handleTalkExceptionOrDisconnect(err);
    }
    throw err;
  }

  private async applyHumanReadAndTypingSimulation(toMid: string): Promise<void> {
    // Best-effort read receipt (`sendChatChecked`)
    try {
      const lastMsgId = this.lastInboundMsgIdByThread.get(toMid);
      if (lastMsgId && typeof this.client?.base?.talk?.sendChatChecked === 'function') {
        await this.client.base.talk.sendChatChecked({
          chatMid: toMid,
          lastMessageId: lastMsgId,
        });
      }
    } catch {
      // best-effort only
    }

    // Short human typing jitter (150ms–450ms in normal mode, skipped in unit tests)
    if (process.env.NODE_ENV !== 'test') {
      const jitterMs = 150 + Math.floor(Math.random() * 301);
      await new Promise((resolve) => setTimeout(resolve, jitterMs));
    }
  }

  /**
   * Send once via the available SDK method; a timeout may follow provider acceptance.
   * Never fall back to another send on an ambiguous result.
   */
  async sendMessage(toMid: string, text: string): Promise<LineSendResult> {
    if (!this.client) {
      throw new Error('Personal LINE client is not connected');
    }

    await this.applyHumanReadAndTypingSimulation(toMid);

    try {
      let sent: any;
      if (typeof this.client.sendCompactMessage === 'function') {
        sent = await this.client.sendCompactMessage(toMid, text);
      } else if (this.client.base?.talk?.sendMessage) {
        sent = await this.client.base.talk.sendMessage({ to: toMid, text, e2ee: true });
      } else if (typeof this.client.sendMessage === 'function') {
        sent = await this.client.sendMessage({ to: toMid, text });
      } else {
        throw new Error('Personal LINE client does not expose sendMessage');
      }

      return {
        providerMessageId: sent?.id ? String(sent.id) : `linejs_${Date.now()}`,
        sentVia: 'personal_e2ee',
      };
    } catch (err) {
      return this.handleTalkOperationError(err);
    }
  }

  /**
   * Refresh the signed-in account's identity alongside a manual contact sync.
   * Never replace a saved name with an empty provider value.
   */
  async syncProfile(): Promise<void> {
    const client = this.client;
    if (!client) return;
    const runEpoch = this.epoch;
    const profile = (await client.getMyProfile?.()) ?? (await client.base?.talk?.getProfile?.());
    if (!profile || this.epoch !== runEpoch || this.client !== client) return;
    const displayName = typeof profile.displayName === 'string' ? profile.displayName.trim() : '';
    const mid = typeof profile.mid === 'string' ? profile.mid.trim() : '';
    const pictureUrl = profile.pictureStatus ? `https://obs.line-scdn.net/${profile.pictureStatus}` : null;
    if (!displayName && !mid && !pictureUrl) return;
    const updated = await lineRepository.updateAccount(this.accountId, {
      ...(displayName ? { display_name: displayName } : {}),
      ...(mid ? { line_mid: mid } : {}),
      ...(pictureUrl ? { avatar_url: pictureUrl } : {}),
    });
    if (this.epoch !== runEpoch || this.client !== client) return;
    emitLineStatus({
      accountId: this.accountId, accountType: 'PERSONAL', status: 'ACTIVE',
      displayName: updated.display_name, lineMid: updated.line_mid, avatarUrl: updated.avatar_url,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Sync all contacts (`LineFriend`) and active message boxes (`LineConversation`) for this Personal LINE account.
   */
  async syncFriends(): Promise<{ synced: number }> {
    if (!this.client) return { synced: 0 };

    try {
      await this.syncProfile();
      const contactByMid = new Map<string, any>();

      if (typeof this.client.fetchUsers === 'function') {
        const fetched = (await this.client.fetchUsers()) ?? [];
        for (const c of fetched) {
          const raw = c?.raw ?? c;
          const mid = c?.mid ?? raw?.mid ?? raw?.targetUserMid;
          if (mid) contactByMid.set(String(mid), c);
        }
      }

      if (this.client.base?.talk) {
        const contactIds: string[] =
          (await this.client.base.talk.getAllContactIds?.()) ?? [];
        if (contactIds.length > 0 && typeof this.client.base.talk.getContacts === 'function') {
          const talkContacts =
            (await this.client.base.talk.getContacts({ mids: contactIds })) ?? [];
          for (const tc of talkContacts) {
            const mid = tc?.mid;
            if (mid && !contactByMid.has(String(mid))) {
              contactByMid.set(String(mid), tc);
            }
          }
        }
      }

      // Also inspect active messageBoxes so conversations with users appear in Inbox
      const messageBoxByMid = new Map<string, { unreadCount: number; deliveredTime?: number }>();
      if (typeof this.client.base?.talk?.getMessageBoxes === 'function') {
        const mBoxesRes = await this.client.base.talk
          .getMessageBoxes({ messageBoxListRequest: { messageBoxCountLimit: 50 } });
        const boxes: any[] = mBoxesRes?.messageBoxes ?? [];
        for (const box of boxes) {
          const boxId = box?.id ? String(box.id) : '';
          if (!boxId) continue;
          const deliveredRaw = box?.lastDeliveredMessageId?.deliveredTime;
          const deliveredMs =
            typeof deliveredRaw === 'bigint'
              ? Number(deliveredRaw)
              : typeof deliveredRaw === 'number'
              ? deliveredRaw
              : undefined;
          messageBoxByMid.set(boxId, {
            unreadCount: Number(box?.unreadCount ?? 0),
            deliveredTime:
              deliveredMs && deliveredMs > 946684800000 && deliveredMs < 2100000000000
                ? deliveredMs
                : Date.now(),
          });
        }
      }

      let synced = 0;
      for (const [mid, c] of contactByMid.entries()) {
        const raw = c?.raw ?? c;
        const displayName =
          c?.displayName ?? raw?.displayName ?? raw?.overriddenDisplayName ?? null;
        const avatarUrl = raw?.pictureStatus
          ? `https://obs.line-scdn.net/${raw.pictureStatus}`
          : null;
        const hasConv = messageBoxByMid.has(mid);

        await lineRepository.upsertFriend(this.accountId, mid, {
          friendship_status: 'friend',
          relationship_kind: 'friend',
          line_display_name: displayName,
          alias_in_nick: raw?.overriddenDisplayName ?? null,
          line_avatar_url: avatarUrl,
          status_message: c?.statusMessage ?? raw?.statusMessage ?? null,
          has_conversation: hasConv,
        });

        if (hasConv) {
          const mb = messageBoxByMid.get(mid)!;
          await lineRepository.upsertConversation({
            line_account_id: this.accountId,
            external_thread_id: mid,
            thread_type: 'user',
            display_name: displayName ?? mid,
            avatar_url: avatarUrl,
            last_message_at: mb.deliveredTime ? new Date(mb.deliveredTime) : new Date(),
          });
        }
        synced++;
      }

      await lineRepository.updateAccount(this.accountId, {
        last_sync_at: new Date(),
        last_sync_error: null,
      });
      return { synced };
    } catch (err) {
      return this.handleTalkOperationError(err);
    }
  }

  /**
   * Sync all joined chats/groups (`LineGroup` & `LineGroupMember`) for this Personal LINE account.
   */
  async syncGroups(): Promise<{ synced: number }> {
    if (!this.client) return { synced: 0 };

    try {
      let chats: any[] = [];
      if (typeof this.client.fetchJoinedChats === 'function') {
        chats = (await this.client.fetchJoinedChats()) ?? [];
      } else if (this.client.base?.talk?.getAllChatMids) {
        const res = await this.client.base.talk.getAllChatMids({
          request: { withMemberChats: true, withInvitedChats: false },
        });
        const mids: string[] = res?.memberChatMids ?? [];
        if (mids.length > 0 && this.client.base.talk.getChats) {
          const chatsRes = await this.client.base.talk.getChats({
            request: { chatMids: mids, withMembers: true, withInvitees: false },
          });
          chats = chatsRes?.chats ?? [];
        }
      }

      let synced = 0;
      for (const chat of chats) {
        const chatMid = chat?.chatMid ?? chat?.mid;
        if (!chatMid) continue;
        const memberMids: string[] = Object.keys(chat?.extra?.groupExtra?.memberMids ?? {});
        const group = await lineRepository.upsertGroup({
          line_group_id: chatMid,
          line_account_id: this.accountId,
          name: chat?.chatName ?? chat?.name ?? `LINE Group ${chatMid.slice(0, 8)}`,
          avatar_url: chat?.picturePath
            ? `https://obs.line-scdn.net${chat.picturePath}`
            : null,
          member_count: memberMids.length || undefined,
          owner_line_uid: chat?.extra?.groupExtra?.creator ?? null,
        });

        for (const memberMid of memberMids.slice(0, 200)) {
          await lineRepository.upsertGroupMember({
            group_id: group.id,
            line_uid: memberMid,
            is_admin: memberMid === chat?.extra?.groupExtra?.creator,
          });
        }
        synced++;
      }

      return { synced };
    } catch (err) {
      return this.handleTalkOperationError(err);
    }
  }

  /**
   * Find a contact on LINE by phone number (Personal account capability).
   */
  async findContactByPhone(phone: string): Promise<{
    found: boolean;
    mid?: string;
    displayName?: string;
    avatarUrl?: string;
  }> {
    if (!this.client?.base?.talk?.findContactsByPhone) {
      throw new Error('Personal LINE client does not support phone lookup or is disconnected');
    }

    try {
      const normalized = phone.trim();
      const res = await this.client.base.talk.findContactsByPhone({
        phones: [normalized],
      });

      const firstKey = res ? Object.keys(res)[0] : undefined;
      const contact = firstKey ? res[firstKey]?.contact ?? res[firstKey] : undefined;
      if (!contact?.mid) {
        return { found: false };
      }

      const avatarUrl = contact.pictureStatus
        ? `https://obs.line-scdn.net/${contact.pictureStatus}`
        : undefined;

      await lineRepository.upsertFriend(this.accountId, contact.mid, {
        friendship_status: 'stranger',
        relationship_kind: 'stranger',
        phone_from_sdk: normalized,
        line_display_name: contact.displayName ?? null,
        line_avatar_url: avatarUrl ?? null,
      });

      return {
        found: true,
        mid: contact.mid,
        displayName: contact.displayName,
        avatarUrl,
      };
    } catch (err) {
      return this.handleTalkOperationError(err);
    }
  }

  /**
   * Send friend request to a target MID.
   */
  async sendFriendRequest(targetMid: string): Promise<{ sent: boolean }> {
    if (!this.client?.base?.talk) {
      throw new Error('Personal LINE client is not connected');
    }

    try {
      if (typeof this.client.base.talk.tryFriendRequest === 'function') {
        await this.client.base.talk.tryFriendRequest({
          midOrEMid: targetMid,
          method: 1,
        });
      } else if (typeof this.client.base.talk.findAndAddContactsByMid === 'function') {
        await this.client.base.talk.findAndAddContactsByMid({
          mid: targetMid,
          type: 0,
        });
      }

      await lineRepository.upsertFriend(this.accountId, targetMid, {
        friendship_status: 'friend',
        relationship_kind: 'friend',
      });

      return { sent: true };
    } catch (err) {
      return this.handleTalkOperationError(err);
    }
  }

  disconnect(): void {
    this.cancelQrWaiter?.();
    this.cancelQrWaiter = null;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch {
        // ignore
      }
      this.abortController = null;
    }
    this.epoch += 1;
    this.isListening = false;
    this.client = null;
  }
}
