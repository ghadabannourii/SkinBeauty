import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { RoutinesController } from '../routines/routines.controller';
import { RoutinesService } from '../routines/routines.service';
import { CurrentUserGuard } from './current-user.guard';
import { OwnershipGuard } from './ownership.guard';
import { IdentityService } from './identity.service';
import { CurrentUser } from './current-user.interface';

/**
 * Tests HTTP réels (Supertest) : vérifient les codes 401/403/200 tels que
 * reçus par le frontend, et pas seulement les exceptions unitaires.
 */
describe('routine-ms — contrôle d\'appartenance HTTP', () => {
  let app: INestApplication;
  let currentUser: CurrentUser;

  const routinesService = {
    findAll: jest.fn().mockResolvedValue([]),
    findByUserId: jest.fn().mockImplementation(async (userId: number) => ({
      _id: 'id-test',
      userId,
      amSteps: [],
      pmSteps: [],
      conflicts: [],
    })),
    findById: jest.fn().mockImplementation(async (id: string) => ({
      _id: id,
      userId: id === 'id-d-autrui' ? 9 : 7,
      amSteps: [],
      pmSteps: [],
      conflicts: [],
    })),
    findConflictsByUserId: jest.fn().mockResolvedValue([]),
    updateSteps: jest.fn(),
    deleteByUserId: jest.fn(),
    generateRoutine: jest.fn(),
    findHistory: jest.fn().mockImplementation(async (userId: number, page: number, limit: number) => ({
      content: [],
      page,
      limit,
      totalElements: 0,
      totalPages: 0,
    })),
    findProgress: jest.fn().mockResolvedValue([]),
    upsertProgress: jest.fn().mockResolvedValue({ completed: true }),
    getProgressSummary: jest.fn().mockResolvedValue({
      userId: 7,
      currentStreak: 0,
    }),
  };

  beforeAll(async () => {
    const identityService = {
      resolve: jest.fn().mockImplementation(async () => currentUser),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [RoutinesController],
      providers: [
        { provide: RoutinesService, useValue: routinesService },
        { provide: IdentityService, useValue: identityService },
        { provide: Reflector, useValue: new Reflector() },
        CurrentUserGuard,
        OwnershipGuard,
        { provide: APP_GUARD, useExisting: CurrentUserGuard },
        { provide: APP_GUARD, useExisting: OwnershipGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    currentUser = {
      profileId: 7,
      subject: 'sub-alice',
      email: 'alice@skinbeauty.tn',
      admin: false,
    };
    jest.clearAllMocks();
  });

  it('401 sans jeton Bearer', async () => {
    await request(app.getHttpServer())
      .get('/routines/user/7')
      .expect(401);
  });

  it('200 pour ses propres données', async () => {
    await request(app.getHttpServer())
      .get('/routines/user/7')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(200);
  });

  it('403 pour les données d\'autrui (IDOR bloqué)', async () => {
    await request(app.getHttpServer())
      .get('/routines/user/9')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(403);
  });

  it('403 sur GET /routines/:id quand la routine appartient à autrui', async () => {
    await request(app.getHttpServer())
      .get('/routines/id-d-autrui')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(403);
  });

  it('403 sur POST /routines/generate avec un userId étranger', async () => {
    await request(app.getHttpServer())
      .post('/routines/generate')
      .set('Authorization', 'Bearer jwt-valide')
      .send({
        userId: 9,
        skinType: 'III',
        skinScore: 60,
        realAge: 30,
        skinAge: 32,
      })
      .expect(403);
  });

  it('403 sur le listing global pour un utilisateur non admin', async () => {
    await request(app.getHttpServer())
      .get('/routines')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(403);
  });

  it('200 sur le listing global pour un admin', async () => {
    currentUser = { ...currentUser, admin: true };
    await request(app.getHttpServer())
      .get('/routines')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(200);
  });

  // ── Historique & suivi journalier ─────────────────────────────
  it('401 sur l’historique sans jeton', async () => {
    await request(app.getHttpServer()).get('/routines/user/7/history').expect(401);
  });

  it('403 sur l’historique d’autrui (IDOR bloqué)', async () => {
    await request(app.getHttpServer())
      .get('/routines/user/9/history')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(403);
  });

  it('200 sur son propre historique avec pagination', async () => {
    await request(app.getHttpServer())
      .get('/routines/user/7/history?page=1&limit=10')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(200)
      .expect((res) => {
        expect(res.body.page).toBe(1);
        expect(res.body.limit).toBe(10);
      });
    expect(routinesService.findHistory).toHaveBeenCalledWith(7, 1, 10);
  });

  it('403 sur l’enregistrement de suivi pour une autre identité', async () => {
    await request(app.getHttpServer())
      .post('/routines/user/9/progress')
      .set('Authorization', 'Bearer jwt-valide')
      .send({
        date: '2026-11-19',
        period: 'AM',
        routineId: 'id-test',
        completedStepOrders: [1],
        totalSteps: 2,
      })
      .expect(403);
  });

  it('400 sur une date de suivi mal formée', async () => {
    await request(app.getHttpServer())
      .get('/routines/user/7/progress?date=19-11-2026')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(400);
  });

  it('200 sur sa propre synthèse de suivi', async () => {
    await request(app.getHttpServer())
      .get('/routines/user/7/progress/summary')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(200)
      .expect((res) => {
        expect(res.body.userId).toBe(7);
      });
  });

  it('403 sur la synthèse de suivi d’autrui', async () => {
    await request(app.getHttpServer())
      .get('/routines/user/9/progress/summary')
      .set('Authorization', 'Bearer jwt-valide')
      .expect(403);
  });
});
