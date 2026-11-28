import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { SpotifyService } from '../src/spotify/spotify.service';

// Exercise real routes, JWT verification, validation, and throttling.
// Unit tests cover the real Spotify service separately.
describe('API (HTTP)', () => {
  let app: INestApplication<App>;
  let token: string;
  const state = 'ab'.repeat(32);
  const spotify = {
    redirectUri: 'http://127.0.0.1:4000/spotify/callback',
    connect: jest.fn(),
    callback: jest.fn(),
    status: jest.fn(),
    profile: jest.fn(),
    sync: jest.fn(),
    disconnect: jest.fn(),
  };

const invitesPath = '/spotify/comparison/invites';
const inviteId = '11111111-1111-4111-8111-111111111111';
const acceptPath = `${invitesPath}/${inviteId}/accept`;

const prisma = {
  user: { findUnique: jest.fn() },
  tasteComparisonInvite: {
    create: jest.fn(),
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  },
  spotifyTasteProfile: { findMany: jest.fn() },
  $transaction: jest.fn(),
};

  beforeEach(async () => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((run) => run(prisma));
    spotify.connect.mockResolvedValue({
      state,
      authorizationUrl: 'https://accounts.spotify.com/authorize',
    });
    spotify.callback.mockResolvedValue({ connected: true });
    spotify.status.mockResolvedValue({ connected: false });
    spotify.profile.mockResolvedValue({
      timeRange: 'medium_term',
      artists: [],
      tracks: [],
    });
    spotify.sync.mockResolvedValue({
      timeRange: 'medium_term',
      artists: [],
      tracks: [],
    });
    spotify.disconnect.mockResolvedValue({ connected: false });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(SpotifyService)
      .useValue(spotify)
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          JWT_ACCESS_SECRET: 'test-only-jwt-secret-at-least-32-bytes-long',
        }),
      )
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    token = await module.get(JwtService).signAsync({ sub: 'listener-1' });

  });

  afterEach(async () => {
    await app?.close();
  });

  it('serves the application health response without a live database', async () => {
    await request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it.each([
    ['post', '/spotify/connect'],
    ['get', '/spotify/status'],
    ['get', '/spotify/taste'],
    ['post', '/spotify/sync'],
    ['delete', '/spotify/disconnect'],
  ] as const)('requires a JWT for %s %s', async (method, path) => {
    await request(app.getHttpServer())[method](path).expect(401);
    for (const method of [
      'connect',
      'status',
      'profile',
      'sync',
      'disconnect',
    ] as const) {
      expect(spotify[method]).not.toHaveBeenCalled();
    }
  });

  it('rejects an invalid JWT', async () => {
    await request(app.getHttpServer())
      .get('/spotify/status')
      .auth('invalid-token', { type: 'bearer' })
      .expect(401);
    expect(spotify.status).not.toHaveBeenCalled();
  });

  it('returns an authorization URL and a scoped HTTP-only state cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/spotify/connect')
      .auth(token, { type: 'bearer' })
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(response.body).toEqual({
      authorizationUrl: 'https://accounts.spotify.com/authorize',
    });
    expect(spotify.connect).toHaveBeenCalledWith('listener-1');
    const cookie = response.headers['set-cookie'][0];
    expect(cookie).toContain(`resonance_spotify_state=${state}`);
    expect(cookie).toMatch(/Path=\/spotify\/callback/);
    expect(cookie).toMatch(/Max-Age=600/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/; Secure/);
  });

  it('marks state cookies secure with an HTTPS redirect', async () => {
    const original = spotify.redirectUri;
    try {
      spotify.redirectUri = 'https://example.com/spotify/callback';
      const response = await request(app.getHttpServer())
        .post('/spotify/connect')
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(response.headers['set-cookie'][0]).toMatch(/; Secure/);
    } finally {
      spotify.redirectUri = original;
    }
  });

  it('limits connection attempts to three per minute', async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await request(app.getHttpServer())
        .post('/spotify/connect')
        .auth(token, { type: 'bearer' })
        .expect(200);
    }
    await request(app.getHttpServer())
      .post('/spotify/connect')
      .auth(token, { type: 'bearer' })
      .expect(429);
    expect(spotify.connect).toHaveBeenCalledTimes(3);
  });

  it('passes callback state and cookie to the service and clears the cookie', async () => {
    const response = await request(app.getHttpServer())
      .get('/spotify/callback')
      .query({ state, code: 'test-code' })
      .set('Cookie', `other=value; resonance_spotify_state=${state}`)
      .expect(200)
      .expect('Content-Type', /html/)
      .expect('Cache-Control', 'no-store')
      .expect('Referrer-Policy', 'no-referrer');
    expect(spotify.callback).toHaveBeenCalledWith(
      state,
      state,
      'test-code',
      undefined,
    );
    expect(response.headers['set-cookie'][0]).toMatch(
      /resonance_spotify_state=;/,
    );
    expect(response.text).toContain('Spotify connected');
  });

  it('returns status for the authenticated owner', async () => {
    await request(app.getHttpServer())
      .get('/spotify/status')
      .auth(token, { type: 'bearer' })
      .expect(200)
      .expect({ connected: false });
    expect(spotify.status).toHaveBeenCalledWith('listener-1');
  });

  it('defaults saved-profile reads to medium_term', async () => {
    await request(app.getHttpServer())
      .get('/spotify/taste')
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(spotify.profile).toHaveBeenCalledWith('listener-1', 'medium_term');
  });

  it.each(['short_term', 'medium_term', 'long_term'])(
    'accepts sync range %s',
    async (timeRange) => {
      await request(app.getHttpServer())
        .post('/spotify/sync')
        .auth(token, { type: 'bearer' })
        .send({ timeRange })
        .expect(200);
      expect(spotify.sync).toHaveBeenCalledWith('listener-1', timeRange);
    },
  );

  it('defaults an empty sync body to medium_term', async () => {
    await request(app.getHttpServer())
      .post('/spotify/sync')
      .auth(token, { type: 'bearer' })
      .send({})
      .expect(200);
    expect(spotify.sync).toHaveBeenCalledWith('listener-1', 'medium_term');
  });

  it.each([
    { timeRange: 'forever' },
    { timeRange: ['short_term'] },
    { timeRange: 'short_term', userId: 'different-user' },
  ])('rejects invalid sync bodies before calling the service', async (body) => {
    await request(app.getHttpServer())
      .post('/spotify/sync')
      .auth(token, { type: 'bearer' })
      .send(body)
      .expect(400);
    expect(spotify.sync).not.toHaveBeenCalled();
  });

  it('rejects invalid taste query ranges', async () => {
    await request(app.getHttpServer())
      .get('/spotify/taste?timeRange=forever')
      .auth(token, { type: 'bearer' })
      .expect(400);
    expect(spotify.profile).not.toHaveBeenCalled();
  });

  it('disconnects the authenticated owner and clears the state cookie', async () => {
    const response = await request(app.getHttpServer())
      .delete('/spotify/disconnect')
      .auth(token, { type: 'bearer' })
      .expect(200)
      .expect({ connected: false });
    expect(spotify.disconnect).toHaveBeenCalledWith('listener-1');
    expect(response.headers['set-cookie'][0]).toMatch(
      /resonance_spotify_state=;/,
    );
  });

  it('hides the manual test page outside development', async () => {
    const original = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'test';
      await request(app.getHttpServer()).get('/spotify/test').expect(404);
    } finally {
      if (original === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = original;
    }
  });
  it('requires a JWT to create or accept a comparison invite', async () => {
  await request(app.getHttpServer())
    .post(invitesPath)
    .send({ recipientUsername: 'listener_2', timeRange: 'medium_term' })
    .expect(401);

  await request(app.getHttpServer()).post(acceptPath).expect(401);

  expect(prisma.tasteComparisonInvite.create).not.toHaveBeenCalled();
  expect(prisma.$transaction).not.toHaveBeenCalled();
});

it('creates an invite and returns overlap when the recipient accepts', async () => {
  const expiresAt = new Date('2099-01-01T00:00:00.000Z');
  const sharedArtist = { spotifyId: 'artist-1', name: 'Artist One', rank: 1 };

  prisma.user.findUnique.mockResolvedValue({ id: 'listener-2' });
  prisma.tasteComparisonInvite.create.mockResolvedValue({
    id: inviteId,
    timeRange: 'medium_term',
    expiresAt,
  });
  prisma.tasteComparisonInvite.findFirst.mockResolvedValue({
    inviterId: 'listener-1',
    timeRange: 'medium_term',
  });
  prisma.tasteComparisonInvite.updateMany.mockResolvedValue({ count: 1 });
  prisma.spotifyTasteProfile.findMany.mockResolvedValue([
    {
      timeRange: 'medium_term',
      connection: { userId: 'listener-1' },
      artists: [sharedArtist],
      tracks: [],
    },
    {
      timeRange: 'medium_term',
      connection: { userId: 'listener-2' },
      artists: [{ ...sharedArtist, rank: 3 }],
      tracks: [],
    },
  ]);

  const invite = await request(app.getHttpServer())
    .post(invitesPath)
    .auth(token, { type: 'bearer' })
    .send({ recipientUsername: 'listener_2', timeRange: 'medium_term' })
    .expect(201);

  expect(invite.body.id).toBe(inviteId);
  expect(prisma.tasteComparisonInvite.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        inviterId: 'listener-1',
        recipientId: 'listener-2',
        timeRange: 'medium_term',
      }),
    }),
  );

  const recipientToken = await app.get(JwtService).signAsync({ sub: 'listener-2' });

  await request(app.getHttpServer())
    .post(`${invitesPath}/${invite.body.id}/accept`)
    .auth(recipientToken, { type: 'bearer' })
    .expect(200)
    .expect({
      timeRange: 'medium_term',
      sharedArtists: [{ spotifyId: 'artist-1', name: 'Artist One' }],
      sharedTracks: [],
      sharedArtistCount: 1,
      sharedTrackCount: 0,
    });

  expect(prisma.tasteComparisonInvite.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: inviteId, recipientId: 'listener-2' },
    }),
  );
});

it('returns 404 to a user outside the invite without reading profiles', async () => {
  prisma.tasteComparisonInvite.findFirst.mockResolvedValue(null);

  const outsiderToken = await app.get(JwtService).signAsync({ sub: 'listener-3' });

  await request(app.getHttpServer())
    .post(acceptPath)
    .auth(outsiderToken, { type: 'bearer' })
    .expect(404);

  expect(prisma.tasteComparisonInvite.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: inviteId, recipientId: 'listener-3' },
    }),
  );
  expect(prisma.tasteComparisonInvite.updateMany).not.toHaveBeenCalled();
  expect(prisma.spotifyTasteProfile.findMany).not.toHaveBeenCalled();
});
});
