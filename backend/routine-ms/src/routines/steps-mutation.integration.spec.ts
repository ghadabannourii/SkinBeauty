import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { RoutinesController } from './routines.controller';
import { RoutinesService } from './routines.service';
import { Routine } from './schemas/routine.schema';
import { RoutineHistory } from './schemas/routine-history.schema';
import { RoutineDailyProgress } from './schemas/routine-daily-progress.schema';
import { ConflictDetectorService } from '../ai-engine/conflict-detector.service';
import { RecommendationService } from '../ai-engine/recommendation.service';
import { ConflictProducerService } from '../messaging/conflict-producer.service';
import { CurrentUserGuard } from '../auth/current-user.guard';
import { OwnershipGuard } from '../auth/ownership.guard';
import { IdentityService } from '../auth/identity.service';
import { CurrentUser } from '../auth/current-user.interface';

/**
 * Tests HTTP (Supertest) des mutations d'étapes : validation stricte,
 * ownership, réindexation et recalcul des conflits via le VRAI détecteur.
 */
describe('routine-ms — ajout et suppression d’étapes', () => {
  let app: INestApplication;
  let currentUser: CurrentUser;
  let routineFake: any;
  let historyModel: { create: jest.Mock };
  let conflictProducerService: { publishHighConflict: jest.Mock };

  const step = (
    order: number,
    productName: string,
    activeIngredient: string,
  ) => ({
    order,
    category: 'serum',
    productName,
    activeIngredient,
    notes: '',
  });

  const makeRoutine = (amSteps: unknown[] = [], pmSteps: unknown[] = []) => ({
    _id: { toString: () => 'routine-42' },
    userId: 7,
    skinType: 'III',
    amSteps,
    pmSteps,
    conflicts: [],
    generatedAt: new Date('2026-01-01T00:00:00.000Z'),
    lastUpdatedAt: new Date('2026-01-01T00:00:00.000Z'),
    save: jest.fn().mockImplementation(async () => routineFake),
  });

  beforeAll(async () => {
    const identityService = {
      resolve: jest.fn().mockImplementation(async () => currentUser),
    };
    const routineModel = {
      findOne: jest.fn().mockImplementation(() => ({
        exec: jest.fn().mockImplementation(async () => routineFake),
      })),
    };
    historyModel = { create: jest.fn().mockResolvedValue({}) };
    const progressModel = { find: jest.fn(), findOneAndUpdate: jest.fn() };
    conflictProducerService = {
      publishHighConflict: jest.fn().mockResolvedValue(undefined),
    };
    const recommendationService = {
      generateAmSteps: jest.fn().mockReturnValue([]),
      generatePmSteps: jest.fn().mockReturnValue([]),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [RoutinesController],
      providers: [
        RoutinesService,
        ConflictDetectorService,
        { provide: RecommendationService, useValue: recommendationService },
        { provide: ConflictProducerService, useValue: conflictProducerService },
        { provide: getModelToken(Routine.name), useValue: routineModel },
        { provide: getModelToken(RoutineHistory.name), useValue: historyModel },
        {
          provide: getModelToken(RoutineDailyProgress.name),
          useValue: progressModel,
        },
        { provide: IdentityService, useValue: identityService },
        { provide: Reflector, useValue: new Reflector() },
        CurrentUserGuard,
        OwnershipGuard,
        { provide: APP_GUARD, useExisting: CurrentUserGuard },
        { provide: APP_GUARD, useExisting: OwnershipGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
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
    routineFake = makeRoutine(
      [step(1, 'Nettoyant', 'Glycerin')],
      [step(1, 'Crème', 'Ceramides')],
    );
    jest.clearAllMocks();
  });

  const auth = (r: request.Test) => r.set('Authorization', 'Bearer jwt-valide');

  const validStep = {
    period: 'AM',
    category: 'serum',
    productName: '  Sérum niacinamide  ',
    activeIngredient: '  Niacinamide  ',
    notes: '  Matin uniquement  ',
  };

  // ── POST /routines/user/:userId/steps ──────────────────────────
  it('ajoute une étape avec un ordre calculé côté serveur', async () => {
    const res = await auth(
      request(app.getHttpServer())
        .post('/routines/user/7/steps')
        .send(validStep),
    ).expect(201);

    expect(res.body.amSteps).toHaveLength(2);
    expect(res.body.amSteps[1]).toEqual({
      order: 2,
      category: 'serum',
      productName: 'Sérum niacinamide',
      activeIngredient: 'Niacinamide',
      notes: 'Matin uniquement',
    });
    expect(res.body.pmSteps).toHaveLength(1);
    expect(historyModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, reason: 'MANUAL_EDIT' }),
    );
  });

  it('401 sur ajout sans jeton', async () => {
    await request(app.getHttpServer())
      .post('/routines/user/7/steps')
      .send(validStep)
      .expect(401);
  });

  it("403 sur ajout pour l'utilisateur d'autrui", async () => {
    await auth(
      request(app.getHttpServer())
        .post('/routines/user/9/steps')
        .send(validStep),
    ).expect(403);
  });

  it('400 sur une catégorie inconnue ou un champ vide', async () => {
    await auth(
      request(app.getHttpServer())
        .post('/routines/user/7/steps')
        .send({ ...validStep, category: 'inconnu' }),
    ).expect(400);

    await auth(
      request(app.getHttpServer())
        .post('/routines/user/7/steps')
        .send({ ...validStep, productName: '   ' }),
    ).expect(400);
  });

  it('400 si le client tente de fournir un ordre ou une période invalide', async () => {
    await auth(
      request(app.getHttpServer())
        .post('/routines/user/7/steps')
        .send({ ...validStep, order: 99 }),
    ).expect(400);

    await auth(
      request(app.getHttpServer())
        .post('/routines/user/7/steps')
        .send({ ...validStep, period: 'NOON' }),
    ).expect(400);
  });

  it('recalcule les conflits et publie après ajout d’un ingrédient à risque', async () => {
    routineFake = makeRoutine(
      [step(1, 'Vitamine C', 'Vitamin C')],
      [step(1, 'Rétinol', 'Retinol')],
    );

    const res = await auth(
      request(app.getHttpServer())
        .post('/routines/user/7/steps')
        .send({
          period: 'AM',
          category: 'treatment',
          productName: 'Acides',
          activeIngredient: 'AHA/BHA',
        }),
    ).expect(201);

    expect(res.body.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: 'high', ingredientB: 'AHA/BHA' }),
      ]),
    );
    expect(conflictProducerService.publishHighConflict).toHaveBeenCalledWith(
      7,
      'routine-42',
      expect.any(Array),
    );
  });

  // ── DELETE /routines/user/:userId/steps/:order ─────────────────
  it('supprime une étape AM et réindexe les ordres sans trou', async () => {
    routineFake = makeRoutine(
      [
        step(1, 'Nettoyant', 'Glycerin'),
        step(2, 'Sérum', 'Niacinamide'),
        step(3, 'Crème', 'Ceramides'),
      ],
      [step(1, 'Rétinol', 'Retinol')],
    );

    const res = await auth(
      request(app.getHttpServer())
        .delete('/routines/user/7/steps/2?period=AM'),
    ).expect(200);

    expect(res.body.amSteps.map((s: any) => s.order)).toEqual([1, 2]);
    expect(res.body.amSteps.map((s: any) => s.productName)).toEqual([
      'Nettoyant',
      'Crème',
    ]);
    expect(res.body.pmSteps).toHaveLength(1);
    expect(historyModel.create).toHaveBeenCalledTimes(1);
  });

  it('supprime dans PM quand la période est explicite', async () => {
    routineFake = makeRoutine(
      [step(1, 'SPF', 'SPF')],
      [
        step(1, 'Sérum', 'Niacinamide'),
        step(2, 'Rétinol', 'Retinol'),
      ],
    );

    const res = await auth(
      request(app.getHttpServer())
        .delete('/routines/user/7/steps/1?period=PM'),
    ).expect(200);

    expect(res.body.amSteps).toHaveLength(1);
    expect(res.body.pmSteps.map((s: any) => s.order)).toEqual([1]);
    expect(res.body.pmSteps[0].productName).toBe('Rétinol');
  });

  it('résout l’ordre dans AM puis PM quand la période est omise', async () => {
    routineFake = makeRoutine([], [step(1, 'Rétinol', 'Retinol')]);

    const res = await auth(
      request(app.getHttpServer()).delete('/routines/user/7/steps/1'),
    ).expect(200);

    expect(res.body.pmSteps).toHaveLength(0);
  });

  it('401 sur suppression sans jeton', async () => {
    await request(app.getHttpServer())
      .delete('/routines/user/7/steps/1')
      .expect(401);
  });

  it("403 sur suppression pour l'utilisateur d'autrui", async () => {
    await auth(
      request(app.getHttpServer()).delete('/routines/user/9/steps/1'),
    ).expect(403);
  });

  it('400 sur un ordre invalide ou absent de la période', async () => {
    await auth(
      request(app.getHttpServer()).delete('/routines/user/7/steps/0'),
    ).expect(400);

    await auth(
      request(app.getHttpServer()).delete('/routines/user/7/steps/passage'),
    ).expect(400);

    await auth(
      request(app.getHttpServer()).delete('/routines/user/7/steps/2.5'),
    ).expect(400);

    await auth(
      request(app.getHttpServer()).delete('/routines/user/7/steps/9?period=AM'),
    ).expect(400);
  });

  it('400 sur une période de query invalide', async () => {
    await auth(
      request(app.getHttpServer()).delete('/routines/user/7/steps/1?period=NOON'),
    ).expect(400);
  });

  it('recalcule les conflits et ne publie plus après suppression du risque', async () => {
    routineFake = makeRoutine(
      [
        step(1, 'Vitamine C', 'Vitamin C'),
        step(2, 'Acides', 'AHA/BHA'),
      ],
      [step(1, 'Rétinol', 'Retinol')],
    );

    const res = await auth(
      request(app.getHttpServer())
        .delete('/routines/user/7/steps/2?period=AM'),
    ).expect(200);

    expect(res.body.conflicts).toEqual([
      expect.objectContaining({ severity: 'medium' }),
    ]);
    expect(conflictProducerService.publishHighConflict).not.toHaveBeenCalled();
  });
});
