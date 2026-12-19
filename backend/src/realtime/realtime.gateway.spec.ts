import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { DeliveryStatus, ReportFormat, ReportStatus, ReportType, UserRole } from '@prisma/client';
import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import { JwtPayload, REDIS_ACCESS_BLACKLIST_PREFIX } from '../auth';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { REALTIME_EVENTS, REALTIME_NAMESPACE } from './realtime.constants';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeService } from './realtime.service';
import { SocketIoAdapter } from './socket-io.adapter';

const JWT_SECRET = 'test-realtime-access-secret';
const BRANCH_A_ID = '11111111-1111-1111-1111-111111111111';
const BRANCH_B_ID = '22222222-2222-2222-2222-222222222222';

interface TestUserRecord {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  branchId: string | null;
  isActive: boolean;
  branch: { id: string; code: string; name: string } | null;
}

const USERS: Record<string, TestUserRecord> = {
  admin: {
    id: 'user-admin',
    email: 'admin@logistics.local',
    fullName: 'System Admin',
    role: UserRole.ADMIN,
    branchId: BRANCH_A_ID,
    isActive: true,
    branch: { id: BRANCH_A_ID, code: 'WH-HN-01', name: 'Kho Hà Nội' },
  },
  branchA: {
    id: 'user-branch-a',
    email: 'manager.a@logistics.local',
    fullName: 'Manager Branch A',
    role: UserRole.WAREHOUSE_MANAGER,
    branchId: BRANCH_A_ID,
    isActive: true,
    branch: { id: BRANCH_A_ID, code: 'WH-HN-01', name: 'Kho Hà Nội' },
  },
  branchB: {
    id: 'user-branch-b',
    email: 'dispatcher.b@logistics.local',
    fullName: 'Dispatcher Branch B',
    role: UserRole.DISPATCHER,
    branchId: BRANCH_B_ID,
    isActive: true,
    branch: { id: BRANCH_B_ID, code: 'WH-HCM-01', name: 'Kho HCM' },
  },
  inactive: {
    id: 'user-inactive',
    email: 'inactive@logistics.local',
    fullName: 'Inactive User',
    role: UserRole.WAREHOUSE_MANAGER,
    branchId: BRANCH_A_ID,
    isActive: false,
    branch: { id: BRANCH_A_ID, code: 'WH-HN-01', name: 'Kho Hà Nội' },
  },
  noBranch: {
    id: 'user-no-branch',
    email: 'nobranch@logistics.local',
    fullName: 'No Branch User',
    role: UserRole.DISPATCHER,
    branchId: null,
    isActive: true,
    branch: null,
  },
};

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('RealtimeGateway (Integration)', () => {
  let app: INestApplication;
  let realtimeService: RealtimeService;
  let jwtService: JwtService;
  let baseUrl: string;
  const revokedJtis = new Set<string>();
  const activeClients: Socket[] = [];

  function signToken(
    user: TestUserRecord,
    overrides: Partial<JwtPayload> = {},
    expiresIn: number = 900,
  ): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      branchId: user.branchId,
      jti: overrides.jti ?? `jti-${user.id}`,
      sid: overrides.sid ?? `sid-${user.id}`,
      type: overrides.type ?? 'access',
    };
    return jwtService.sign(payload, { secret: JWT_SECRET, expiresIn });
  }

  function createClient(options: {
    auth?: Record<string, unknown>;
    extraHeaders?: Record<string, string>;
  } = {}): Socket {
    const socket = io(`${baseUrl}${REALTIME_NAMESPACE}`, {
      transports: ['websocket'],
      autoConnect: false,
      reconnection: false,
      auth: options.auth,
      extraHeaders: options.extraHeaders,
    });
    activeClients.push(socket);
    return socket;
  }

  function connectAndExpectSuccess(socket: Socket): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
      socket.once('connect', () => {
        clearTimeout(timeout);
        resolve();
      });
      socket.once('connect_error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
      socket.connect();
    });
  }

  function connectAndExpectError(socket: Socket): Promise<Error & { data?: { code?: string } }> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Expected connect_error timeout')), 5000);
      socket.once('connect', () => {
        clearTimeout(timeout);
        reject(new Error('Expected connection to be rejected, but it connected'));
      });
      socket.once('connect_error', (err) => {
        clearTimeout(timeout);
        resolve(err as Error & { data?: { code?: string } });
      });
      socket.connect();
    });
  }

  beforeAll(async () => {
    const configService = {
      get: (key: string, defaultValue?: string) => {
        if (key === 'JWT_ACCESS_SECRET') return JWT_SECRET;
        if (key === 'CORS_ORIGIN') return 'http://localhost:5173, https://ops.example.com';
        return defaultValue;
      },
    };

    const prismaMock = {
      user: {
        findUnique: jest.fn(({ where }: { where: { id: string } }) => {
          const user = Object.values(USERS).find((u) => u.id === where.id) ?? null;
          return Promise.resolve(user);
        }),
      },
    };

    const redisClientMock = {
      get: jest.fn((key: string) => {
        if (key.startsWith(REDIS_ACCESS_BLACKLIST_PREFIX)) {
          const jti = key.slice(REDIS_ACCESS_BLACKLIST_PREFIX.length);
          return Promise.resolve(revokedJtis.has(jti) ? '1' : null);
        }
        return Promise.resolve(null);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [JwtModule.register({})],
      providers: [
        RealtimeService,
        RealtimeGateway,
        { provide: ConfigService, useValue: configService },
        { provide: PrismaService, useValue: prismaMock },
        { provide: RedisService, useValue: { getClient: () => redisClientMock } },
      ],
    }).compile();

    app = module.createNestApplication();
    app.useWebSocketAdapter(new SocketIoAdapter(app, configService as unknown as ConfigService));
    await app.init();
    await app.listen(0);

    const address = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
    realtimeService = module.get(RealtimeService);
    jwtService = module.get(JwtService);
  });

  afterEach(() => {
    revokedJtis.clear();
    while (activeClients.length > 0) {
      const client = activeClients.pop()!;
      client.removeAllListeners();
      client.disconnect();
    }
  });

  afterAll(async () => {
    await app.close();
  });

  describe('handshake authentication', () => {
    it('rejects connection when token is missing', async () => {
      const socket = createClient();
      const err = await connectAndExpectError(socket);
      expect(err.message).toContain('Missing');
      expect(err.data?.code).toBe('UNAUTHORIZED');
    });

    it('rejects connection when token is expired', async () => {
      const expiredToken = signToken(USERS.branchA, { jti: 'expired-jti' }, -10);
      const socket = createClient({ auth: { token: expiredToken } });
      const err = await connectAndExpectError(socket);
      expect(err.message).toContain('expired');
      expect(err.data?.code).toBe('UNAUTHORIZED');
    });

    it('rejects connection when token is revoked in Redis blacklist', async () => {
      revokedJtis.add('revoked-jti');
      const token = signToken(USERS.branchA, { jti: 'revoked-jti' });
      const socket = createClient({ auth: { token } });
      const err = await connectAndExpectError(socket);
      expect(err.message).toContain('revoked');
      expect(err.data?.code).toBe('UNAUTHORIZED');
    });

    it('rejects connection when user is inactive', async () => {
      const token = signToken(USERS.inactive);
      const socket = createClient({ auth: { token } });
      const err = await connectAndExpectError(socket);
      expect(err.message).toContain('inactive');
      expect(err.data?.code).toBe('UNAUTHORIZED');
    });

    it('rejects connection when non-ADMIN user has no branchId', async () => {
      const token = signToken(USERS.noBranch);
      const socket = createClient({ auth: { token } });
      const err = await connectAndExpectError(socket);
      expect(err.message).toContain('branch');
      expect(err.data?.code).toBe('FORBIDDEN');
    });

    it('rejects refresh token on handshake', async () => {
      const refreshToken = signToken(USERS.branchA, { type: 'refresh', jti: 'refresh-jti' });
      const socket = createClient({ auth: { token: refreshToken } });
      const err = await connectAndExpectError(socket);
      expect(err.data?.code).toBe('UNAUTHORIZED');
    });

    it('accepts Bearer token in auth.token and Authorization header', async () => {
      const token = signToken(USERS.branchA);

      const authBearerSocket = createClient({ auth: { token: `Bearer ${token}` } });
      await connectAndExpectSuccess(authBearerSocket);
      expect(authBearerSocket.connected).toBe(true);

      const headerSocket = createClient({
        extraHeaders: { Authorization: `Bearer ${token}` },
      });
      await connectAndExpectSuccess(headerSocket);
      expect(headerSocket.connected).toBe(true);
    });
  });

  describe('room isolation & event delivery', () => {
    it('delivers branch A events only to branch A and ADMIN (without duplicates), not branch B', async () => {
      const adminSocket = createClient({ auth: { token: signToken(USERS.admin) } });
      const branchASocket = createClient({ auth: { token: signToken(USERS.branchA) } });
      const branchBSocket = createClient({ auth: { token: signToken(USERS.branchB) } });

      await Promise.all([
        connectAndExpectSuccess(adminSocket),
        connectAndExpectSuccess(branchASocket),
        connectAndExpectSuccess(branchBSocket),
      ]);

      // Wait briefly so handleConnection async socket.join completes.
      await delay(50);

      const adminReceived: Array<{ event: string; payload: unknown }> = [];
      const branchAReceived: Array<{ event: string; payload: unknown }> = [];
      const branchBReceived: Array<{ event: string; payload: unknown }> = [];

      for (const event of [
        REALTIME_EVENTS.DELIVERY_CREATED,
        REALTIME_EVENTS.DELIVERY_STATUS_UPDATED,
        REALTIME_EVENTS.INVENTORY_UPDATED,
      ]) {
        adminSocket.on(event, (payload: unknown) => adminReceived.push({ event, payload }));
        branchASocket.on(event, (payload: unknown) => branchAReceived.push({ event, payload }));
        branchBSocket.on(event, (payload: unknown) => branchBReceived.push({ event, payload }));
      }

      const branchACreated = {
        orderId: 'order-a-1',
        orderCode: 'DO-20261219-A001',
        branchId: BRANCH_A_ID,
        status: DeliveryStatus.PENDING,
        createdBy: USERS.branchA.id,
        createdAt: '2026-12-19T10:00:00.000Z',
      };
      const branchAStatus = {
        orderId: 'order-a-1',
        orderCode: 'DO-20261219-A001',
        branchId: BRANCH_A_ID,
        fromStatus: DeliveryStatus.PENDING,
        toStatus: DeliveryStatus.PICKING,
        changedBy: USERS.branchA.id,
        updatedAt: '2026-12-19T10:05:00.000Z',
        note: 'Picking',
        failedReason: null,
      };
      const branchAInventory = {
        branchId: BRANCH_A_ID,
        action: 'ORDER_RESERVE' as const,
        reason: 'Reserved for order DO-20261219-A001',
        productIds: ['prod-1'],
        batchIds: ['batch-1'],
        updatedBy: USERS.branchA.id,
        updatedAt: '2026-12-19T10:00:00.000Z',
        referenceId: 'order-a-1',
      };
      const branchBCreated = {
        orderId: 'order-b-1',
        orderCode: 'DO-20261219-B001',
        branchId: BRANCH_B_ID,
        status: DeliveryStatus.PENDING,
        createdBy: USERS.branchB.id,
        createdAt: '2026-12-19T10:10:00.000Z',
      };

      realtimeService.emitDeliveryCreated(branchACreated);
      realtimeService.emitDeliveryStatusUpdated(branchAStatus);
      realtimeService.emitInventoryUpdated(branchAInventory);
      realtimeService.emitDeliveryCreated(branchBCreated);

      await delay(100);

      expect(branchAReceived).toHaveLength(3);
      expect(branchAReceived.map((item) => item.event)).toEqual([
        REALTIME_EVENTS.DELIVERY_CREATED,
        REALTIME_EVENTS.DELIVERY_STATUS_UPDATED,
        REALTIME_EVENTS.INVENTORY_UPDATED,
      ]);
      expect(branchAReceived[0].payload).toEqual(branchACreated);

      expect(branchBReceived).toHaveLength(1);
      expect(branchBReceived[0]).toEqual({
        event: REALTIME_EVENTS.DELIVERY_CREATED,
        payload: branchBCreated,
      });

      expect(adminReceived).toHaveLength(4);
      expect(adminReceived.filter((item) => item.event === REALTIME_EVENTS.DELIVERY_CREATED)).toHaveLength(2);
    });

    it('delivers user-targeted report.status_updated only to the target user', async () => {
      const adminSocket = createClient({ auth: { token: signToken(USERS.admin) } });
      const branchASocket = createClient({ auth: { token: signToken(USERS.branchA) } });
      const branchBSocket = createClient({ auth: { token: signToken(USERS.branchB) } });

      await Promise.all([
        connectAndExpectSuccess(adminSocket),
        connectAndExpectSuccess(branchASocket),
        connectAndExpectSuccess(branchBSocket),
      ]);
      await delay(50);

      const receivedByAdmin: unknown[] = [];
      const receivedByA: unknown[] = [];
      const receivedByB: unknown[] = [];

      adminSocket.on(REALTIME_EVENTS.REPORT_STATUS_UPDATED, (p) => receivedByAdmin.push(p));
      branchASocket.on(REALTIME_EVENTS.REPORT_STATUS_UPDATED, (p) => receivedByA.push(p));
      branchBSocket.on(REALTIME_EVENTS.REPORT_STATUS_UPDATED, (p) => receivedByB.push(p));

      const reportPayload = {
        jobId: 'job-123',
        type: ReportType.DELIVERY_ORDERS,
        format: ReportFormat.PDF,
        status: ReportStatus.COMPLETED,
        fileName: 'deliveries.pdf',
        totalRows: 42,
        updatedAt: '2026-12-19T11:00:00.000Z',
      };

      realtimeService.emitReportStatusUpdated(USERS.branchA.id, reportPayload);
      await delay(100);

      expect(receivedByA).toEqual([reportPayload]);
      expect(receivedByB).toHaveLength(0);
      expect(receivedByAdmin).toHaveLength(0);
    });

    it('does not allow clients to join another branch room via arbitrary events', async () => {
      const branchASocket = createClient({ auth: { token: signToken(USERS.branchA) } });
      await connectAndExpectSuccess(branchASocket);
      await delay(50);

      const received: unknown[] = [];
      branchASocket.on(REALTIME_EVENTS.DELIVERY_CREATED, (p) => received.push(p));

      branchASocket.emit('join', `branch:${BRANCH_B_ID}`);
      branchASocket.emit('joinRoom', { room: 'branch:all' });
      await delay(50);

      realtimeService.emitDeliveryCreated({
        orderId: 'order-b-secret',
        orderCode: 'DO-20261219-B999',
        branchId: BRANCH_B_ID,
        status: DeliveryStatus.PENDING,
        createdBy: USERS.branchB.id,
        createdAt: '2026-12-19T12:00:00.000Z',
      });
      await delay(100);

      expect(received).toHaveLength(0);
    });
  });
});
