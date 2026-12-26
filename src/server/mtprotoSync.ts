import { Api, TelegramClient, utils } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { parseMtprotoEnvConfig, withTimeout } from '../lib/botLogic.ts';
import type { MemberRole } from '../types.ts';

export interface MtprotoMemberRecord {
  userId: number;
  username: string | null;
  fullName: string;
  role: MemberRole;
  isBot: boolean;
}

export interface MtprotoConfigStatus {
  configured: boolean;
  hasApiId: boolean;
  hasApiHash: boolean;
  hasSession: boolean;
}

export interface MtprotoSyncResult {
  ok: boolean;
  members: MtprotoMemberRecord[];
  expectedTotal?: number | null;
  usedHistoryScan?: boolean;
  participantError?: string;
  error?: string;
}

export function getMtprotoConfigStatus(): MtprotoConfigStatus {
  const parsed = parseMtprotoEnvConfig(process.env);
  return {
    configured: parsed.configured,
    hasApiId: parsed.hasApiId,
    hasApiHash: parsed.hasApiHash,
    hasSession: parsed.hasSession,
  };
}

export function isMtprotoConfigured(): boolean {
  return parseMtprotoEnvConfig(process.env).configured;
}

const ROLE_WEIGHT: Record<MemberRole, number> = {
  member: 0,
  administrator: 1,
  owner: 2,
};

function mergeUserIntoMap(
  map: Map<number, MtprotoMemberRecord>,
  user: Api.User,
  detectedRole?: MemberRole
): void {
  if (user.deleted || user.bot) return;
  const uid = Number(String(user.id));
  if (!Number.isSafeInteger(uid) || uid <= 0) return;

  const fullName =
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
    user.username ||
    'Member';
  const username = user.username ? user.username.replace(/^@/, '') : null;

  let role: MemberRole = detectedRole ?? 'member';
  const participant = (user as Api.User & { participant?: unknown }).participant;
  if (participant instanceof Api.ChannelParticipantCreator || participant instanceof Api.ChatParticipantCreator) {
    role = 'owner';
  } else if (participant instanceof Api.ChannelParticipantAdmin || participant instanceof Api.ChatParticipantAdmin) {
    role = 'administrator';
  }

  const prev = map.get(uid);
  if (!prev) {
    map.set(uid, {
      userId: uid,
      username,
      fullName,
      role,
      isBot: Boolean(user.bot),
    });
    return;
  }

  const bestRole = ROLE_WEIGHT[role] > ROLE_WEIGHT[prev.role] ? role : prev.role;
  map.set(uid, {
    userId: uid,
    username: username ?? prev.username,
    fullName: fullName !== 'Member' ? fullName : prev.fullName,
    role: bestRole,
    isBot: prev.isBot || Boolean(user.bot),
  });
}

async function resolveTargetEntity(client: TelegramClient, botChatId: number): Promise<unknown> {
  try {
    const direct = await client.getEntity(botChatId);
    if (direct) return direct;
  } catch {
    // Fall through to dialog scan so cold StringSession learns group access_hash
  }

  const targetStr = String(botChatId);
  const rawBareId = targetStr.startsWith('-100')
    ? targetStr.slice(4)
    : targetStr.startsWith('-')
      ? targetStr.slice(1)
      : targetStr;

  for (const folder of [undefined, 1] as const) {
    const dialogs = await client.getDialogs({
      limit: 1000,
      ...(folder !== undefined ? { folder } : {}),
    }).catch(() => []);

    for (const d of dialogs) {
      if (!d?.entity) continue;
      try {
        const peerId = String(utils.getPeerId(d.entity));
        const dId = d.id !== undefined ? String(d.id) : '';
        const entId = 'id' in d.entity && d.entity.id !== undefined ? String(d.entity.id) : '';
        if (peerId === targetStr || dId === targetStr || entId === rawBareId) {
          return d.entity;
        }
      } catch {
        // Ignore dialog entity check error
      }
    }
  }

  return await client.getEntity(botChatId);
}

export async function syncGroupParticipantsMtproto(
  botChatId: number,
  expectedChatMemberCount?: number | null
): Promise<MtprotoSyncResult> {
  const parsedCfg = parseMtprotoEnvConfig(process.env);
  if (!parsedCfg.configured) {
    return {
      ok: false,
      members: [],
      error:
        `MTProto secrets incomplete on server (API_ID=${parsedCfg.hasApiId ? 'OK' : 'MISSING'}, ` +
        `API_HASH=${parsedCfg.hasApiHash ? 'OK' : 'MISSING'}, SESSION=${parsedCfg.hasSession ? 'OK' : 'MISSING'}).`,
    };
  }

  const { apiId, apiHash, session: sessionStr } = parsedCfg;

  const client = new TelegramClient(new StringSession(sessionStr), apiId, apiHash, {
    connectionRetries: 2,
  });

  try {
    await client.connect();
    const targetPeer = await resolveTargetEntity(client, botChatId);
    if (!targetPeer) {
      return {
        ok: false,
        members: [],
        error:
          'Could not find this Telegram group in the session account dialogs. Make sure the Telegram account used for TELEGRAM_SESSION has joined this group.',
      };
    }

    const memberMap = new Map<number, MtprotoMemberRecord>();
    const isChannel = targetPeer instanceof Api.Channel;
    let participantError: string | undefined;

    // 1. Fetch via standard GetParticipants
    try {
      const participants = await client.getParticipants(targetPeer as Parameters<typeof client.getParticipants>[0], {
        limit: 10000,
      });
      for (const user of participants) {
        if (user instanceof Api.User) {
          mergeUserIntoMap(memberMap, user);
        }
      }
    } catch (partErr) {
      participantError = partErr instanceof Error ? partErr.message : String(partErr);
    }

    // 2. For supergroups, also pull Admins + Recent + multi-prefix sweep when Telegram caps q:"" at ~200 or hides partial members
    if (isChannel) {
      try {
        const admins = await client.getParticipants(targetPeer as Parameters<typeof client.getParticipants>[0], {
          filter: new Api.ChannelParticipantsAdmins(),
          limit: 200,
        });
        for (const u of admins) {
          if (u instanceof Api.User) mergeUserIntoMap(memberMap, u);
        }
      } catch {
        // Ignore if admin filter restricted
      }

      if (!participantError) {
        try {
          const recent = await client.getParticipants(targetPeer as Parameters<typeof client.getParticipants>[0], {
            filter: new Api.ChannelParticipantsRecent(),
            limit: 200,
          });
          for (const u of recent) {
            if (u instanceof Api.User) mergeUserIntoMap(memberMap, u);
          }
        } catch {
          // Ignore recent filter restriction
        }

        const expected = expectedChatMemberCount ?? 0;
        const needsAggressiveSweep =
          memberMap.size >= 150 || (expected > 0 && memberMap.size < expected - 5);

        if (needsAggressiveSweep) {
          const prefixes = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('');
          const deadline = Date.now() + 14000;
          for (const prefix of prefixes) {
            if (Date.now() >= deadline) break;
            if (expected > 0 && memberMap.size >= expected - 1) break;
            try {
              const batch = await client.getParticipants(
                targetPeer as Parameters<typeof client.getParticipants>[0],
                {
                  search: prefix,
                  limit: 200,
                }
              );
              for (const u of batch) {
                if (u instanceof Api.User) mergeUserIntoMap(memberMap, u);
              }
              await new Promise((r) => setTimeout(r, 75));
            } catch {
              break;
            }
          }
        }
      }
    }

    // 3. Always supplement with recent Message History scan if participants are still incomplete or participant lookup was blocked ("Hide Members")
    let usedHistoryScan = false;
    const expected = expectedChatMemberCount ?? 0;
    const shouldScanHistory =
      Boolean(participantError) ||
      memberMap.size === 0 ||
      (expected > 0 && memberMap.size < expected - 2);

    if (shouldScanHistory) {
      try {
        usedHistoryScan = true;
        const messages = await client.getMessages(targetPeer as Parameters<typeof client.getMessages>[0], {
          limit: 600,
        });
        for (const msg of messages) {
          const entities = (msg as { _entities?: Map<string, unknown> })._entities;
          if (entities) {
            for (const ent of entities.values()) {
              if (ent instanceof Api.User) {
                mergeUserIntoMap(memberMap, ent);
              }
            }
          }
          const sender = (msg as { sender?: unknown }).sender;
          if (sender instanceof Api.User) {
            mergeUserIntoMap(memberMap, sender);
          }
        }
      } catch (histErr) {
        if (memberMap.size === 0 && !participantError) {
          participantError = histErr instanceof Error ? histErr.message : String(histErr);
        }
      }
    }

    if (memberMap.size === 0 && participantError) {
      return {
        ok: false,
        members: [],
        expectedTotal: expectedChatMemberCount ?? null,
        usedHistoryScan,
        participantError,
        error: participantError,
      };
    }

    return {
      ok: true,
      members: [...memberMap.values()],
      expectedTotal: expectedChatMemberCount ?? null,
      usedHistoryScan,
      participantError,
    };
  } catch (err) {
    return {
      ok: false,
      members: [],
      expectedTotal: expectedChatMemberCount ?? null,
      error: err instanceof Error ? err.message : 'MTProto participant sync failed.',
    };
  } finally {
    await client.disconnect().catch(() => {});
  }
}

export interface MtprotoUsernameLookupResult {
  ok: boolean;
  user?: MtprotoMemberRecord;
  error?: string;
}

function userToMtprotoRecord(user: Api.User, detectedRole?: MemberRole): MtprotoMemberRecord | null {
  if (user.deleted) return null;
  const uid = Number(String(user.id));
  if (!Number.isSafeInteger(uid) || uid <= 0) return null;
  const fullName =
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
    user.username ||
    'Member';
  const username = user.username ? user.username.replace(/^@/, '') : null;
  return {
    userId: uid,
    username,
    fullName,
    role: detectedRole ?? 'member',
    isBot: Boolean(user.bot),
  };
}

export async function resolveUsernameMtproto(
  botChatId: number,
  rawUsername: string
): Promise<MtprotoUsernameLookupResult> {
  const clean = rawUsername.trim().replace(/^@/, '').toLowerCase();
  if (!clean) {
    return { ok: false, error: 'Empty username.' };
  }

  const parsedCfg = parseMtprotoEnvConfig(process.env);
  if (!parsedCfg.configured) {
    return { ok: false, error: 'MTProto not configured.' };
  }

  const client = new TelegramClient(
    new StringSession(parsedCfg.session),
    parsedCfg.apiId,
    parsedCfg.apiHash,
    { connectionRetries: 1 }
  );

  try {
    await withTimeout(client.connect(), 8000, 'MTProto username lookup connect');

    const targetPeer = await withTimeout(
      resolveTargetEntity(client, botChatId),
      7000,
      'MTProto group lookup'
    ).catch(() => null);

    if (targetPeer) {
      try {
        const matches = await withTimeout(
          client.getParticipants(targetPeer as Parameters<typeof client.getParticipants>[0], {
            search: clean,
            limit: 30,
          }),
          7000,
          'MTProto participant search'
        );
        for (const u of matches) {
          if (u instanceof Api.User && (u.username || '').toLowerCase() === clean) {
            const rec = userToMtprotoRecord(u);
            if (rec) return { ok: true, user: rec };
          }
        }
      } catch {
        // Group participant list may be hidden; fall through to history & global lookup
      }

      try {
        const recent = await withTimeout(
          client.getMessages(targetPeer as Parameters<typeof client.getMessages>[0], {
            limit: 150,
          }),
          7000,
          'MTProto recent message scan'
        );
        for (const msg of recent) {
          const entities = (msg as { _entities?: Map<string, unknown> })._entities;
          if (entities) {
            for (const ent of entities.values()) {
              if (ent instanceof Api.User && (ent.username || '').toLowerCase() === clean) {
                const rec = userToMtprotoRecord(ent);
                if (rec) return { ok: true, user: rec };
              }
            }
          }
          const sender = (msg as { sender?: unknown }).sender;
          if (sender instanceof Api.User && (sender.username || '').toLowerCase() === clean) {
            const rec = userToMtprotoRecord(sender);
            if (rec) return { ok: true, user: rec };
          }
        }
      } catch {
        // Ignore history scan error and try global username lookup
      }
    }

    try {
      const entity = await withTimeout(
        client.getEntity(clean),
        7000,
        'MTProto global username resolve'
      );
      if (entity instanceof Api.User) {
        const rec = userToMtprotoRecord(entity);
        if (rec) return { ok: true, user: rec };
      }
      return { ok: false, error: 'Handle belongs to a channel/group, not a user account.' };
    } catch (entityErr) {
      return {
        ok: false,
        error: entityErr instanceof Error ? entityErr.message : 'Username not found via MTProto.',
      };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'MTProto username resolution failed.',
    };
  } finally {
    await withTimeout(client.disconnect(), 2500, 'MTProto disconnect').catch(() => {});
  }
}

export interface MtprotoPurgeResult {
  ok: boolean;
  deletedCount: number;
  cancelled: boolean;
  yielded: boolean;
  nextEndId: number | null;
  lowestScannedId: number;
  error?: string;
}

export async function purgeHistoryMtproto(params: {
  botChatId: number;
  startId: number;
  endId: number;
  excludeIds?: Set<number>;
  maxSliceMs?: number;
  shouldCancel?: () => boolean;
  onProgress?: (info: { deletedCount: number; lowestScannedId: number }) => Promise<void> | void;
}): Promise<MtprotoPurgeResult> {
  const { botChatId, startId, endId, excludeIds, maxSliceMs = Infinity, shouldCancel, onProgress } = params;
  const parsedCfg = parseMtprotoEnvConfig(process.env);
  if (!parsedCfg.configured) {
    return {
      ok: false,
      deletedCount: 0,
      cancelled: false,
      yielded: false,
      nextEndId: endId,
      lowestScannedId: endId,
      error: 'MTProto not configured.',
    };
  }

  const { apiId, apiHash, session: sessionStr } = parsedCfg;

  const client = new TelegramClient(new StringSession(sessionStr), apiId, apiHash, {
    connectionRetries: 1,
  });

  let deletedCount = 0;
  let lowestScannedId = endId;
  let cancelled = false;
  let yielded = false;
  let nextEndId: number | null = null;
  let lastProgressAt = 0;
  const deadlineAt = Number.isFinite(maxSliceMs) ? Date.now() + maxSliceMs : Infinity;

  try {
    await withTimeout(client.connect(), 12000, 'MTProto connect');
    const targetPeer = await withTimeout(resolveTargetEntity(client, botChatId), 12000, 'MTProto target lookup');
    if (!targetPeer) {
      return {
        ok: false,
        deletedCount: 0,
        cancelled: false,
        yielded: false,
        nextEndId: null,
        lowestScannedId,
        error: 'Group not found in MTProto session account.',
      };
    }

    const minIdExclusive = Math.max(0, startId - 1);
    const isSupergroup = targetPeer instanceof Api.Channel;

    const emitProgress = () => {
      const now = Date.now();
      if (onProgress && now - lastProgressAt >= 3000) {
        lastProgressAt = now;
        void Promise.resolve(onProgress({ deletedCount, lowestScannedId })).catch(() => {});
      }
    };

    if (isSupergroup) {
      const inputChannel = utils.getInputChannel(targetPeer);
      let curEnd = endId;
      let waveSize = 2;
      let emptyWaveStreak = 0;

      while (curEnd >= startId) {
        if (shouldCancel?.()) {
          cancelled = true;
          break;
        }
        if (Date.now() >= deadlineAt) {
          yielded = true;
          nextEndId = curEnd;
          break;
        }

        const batches: number[][] = [];
        for (let w = 0; w < waveSize && curEnd >= startId; w += 1) {
          const wStart = Math.max(startId, curEnd - 99);
          const ids: number[] = [];
          for (let id = wStart; id <= curEnd; id += 1) {
            if (!excludeIds?.has(id)) {
              ids.push(id);
            }
          }
          if (ids.length > 0) {
            batches.push(ids);
          }
          curEnd = wStart - 1;
        }

        if (batches.length === 0) break;
        lowestScannedId = Math.min(lowestScannedId, batches[batches.length - 1][0]);

        let waveDeleted = 0;
        let hitFlood = false;
        let fatalErr: unknown = null;

        await Promise.all(
          batches.map(async (batchIds) => {
            let attempt = 0;
            while (attempt < 3) {
              attempt += 1;
              try {
                const res = await withTimeout(
                  client.invoke(
                    new Api.channels.DeleteMessages({
                      channel: inputChannel,
                      id: batchIds,
                    })
                  ),
                  15000,
                  'MTProto DeleteMessages'
                );
                waveDeleted += res?.ptsCount ?? 0;
                return;
              } catch (delErr) {
                const errMsg = delErr instanceof Error ? delErr.message : String(delErr);
                const floodMatch = errMsg.match(/FLOOD_WAIT_(\d+)/i);
                if (floodMatch && attempt < 3) {
                  hitFlood = true;
                  const waitSec = Math.min(Number(floodMatch[1]) + 1, 18);
                  if (Date.now() + waitSec * 1000 >= deadlineAt) {
                    yielded = true;
                    nextEndId = Math.max(batches[0][batches[0].length - 1], curEnd);
                    return;
                  }
                  await new Promise((r) => setTimeout(r, waitSec * 1000));
                  continue;
                }
                fatalErr = delErr;
                return;
              }
            }
          })
        );

        if (yielded) {
          break;
        }
        if (fatalErr) {
          throw fatalErr;
        }

        deletedCount += waveDeleted;
        emitProgress();

        if (hitFlood) {
          waveSize = 1;
        } else if (waveSize < 3) {
          waveSize += 1;
        }

        if (waveDeleted === 0) {
          emptyWaveStreak += 1;
          if (emptyWaveStreak >= 3 && curEnd >= startId) {
            const probe = await withTimeout(
              client.getMessages(targetPeer as Parameters<typeof client.getMessages>[0], {
                limit: 1,
                maxId: curEnd + 1,
                minId: minIdExclusive,
              }),
              12000,
              'MTProto gap probe'
            );
            if (!probe || probe.length === 0 || typeof probe[0]?.id !== 'number') {
              break;
            }
            curEnd = excludeIds?.has(probe[0].id) ? probe[0].id - 1 : Math.min(curEnd, probe[0].id);
            lowestScannedId = Math.min(lowestScannedId, curEnd);
            emptyWaveStreak = 0;
          }
        } else {
          emptyWaveStreak = 0;
        }

        await new Promise((r) => setTimeout(r, hitFlood ? 350 : 120));
      }
    } else {
      let curMaxId = endId + 1;

      while (curMaxId > startId) {
        if (shouldCancel?.()) {
          cancelled = true;
          break;
        }
        if (Date.now() >= deadlineAt) {
          yielded = true;
          nextEndId = curMaxId - 1;
          break;
        }

        const msgs = await withTimeout(
          client.getMessages(targetPeer as Parameters<typeof client.getMessages>[0], {
            limit: 100,
            maxId: curMaxId,
            minId: minIdExclusive,
          }),
          15000,
          'MTProto getMessages'
        );

        if (!msgs || msgs.length === 0) {
          break;
        }

        const allFetchedIds: number[] = [];
        const deleteIds: number[] = [];
        for (const m of msgs) {
          if (typeof m.id !== 'number' || m.id <= 0) continue;
          allFetchedIds.push(m.id);
          if (m.id >= startId && m.id <= endId && !excludeIds?.has(m.id)) {
            deleteIds.push(m.id);
          }
        }

        if (allFetchedIds.length === 0) {
          break;
        }

        const batchLowest = Math.min(...allFetchedIds);
        lowestScannedId = Math.min(lowestScannedId, batchLowest);

        if (deleteIds.length > 0) {
          let attempt = 0;
          while (attempt < 3) {
            attempt += 1;
            try {
              await withTimeout(
                client.deleteMessages(
                  targetPeer as Parameters<typeof client.deleteMessages>[0],
                  deleteIds,
                  { revoke: true }
                ),
                15000,
                'MTProto deleteMessages'
              );
              deletedCount += deleteIds.length;
              break;
            } catch (delErr) {
              const errMsg = delErr instanceof Error ? delErr.message : String(delErr);
              const floodMatch = errMsg.match(/FLOOD_WAIT_(\d+)/i);
              if (floodMatch && attempt < 3) {
                const waitSec = Math.min(Number(floodMatch[1]) + 1, 18);
                await new Promise((r) => setTimeout(r, waitSec * 1000));
                continue;
              }
              throw delErr;
            }
          }
        }

        if (batchLowest >= curMaxId) {
          break;
        }
        curMaxId = batchLowest;
        emitProgress();
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    return {
      ok: true,
      deletedCount,
      cancelled,
      yielded,
      nextEndId,
      lowestScannedId,
    };
  } catch (err) {
    return {
      ok: false,
      deletedCount,
      cancelled,
      yielded,
      nextEndId,
      lowestScannedId,
      error: err instanceof Error ? err.message : 'MTProto history purge failed.',
    };
  } finally {
    await withTimeout(client.disconnect(), 3000, 'MTProto disconnect').catch(() => {});
  }
}
