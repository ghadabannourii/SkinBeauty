import { BadRequestException } from '@nestjs/common';
import { RoutinesService } from './routines.service';

/**
 * Tests unitaires de l'historique et du suivi journalier.
 * Les modèles Mongoose sont simulés : aucun MongoDB n'est nécessaire.
 */

type AnyMock = jest.Mock;

function chainable(resolved: unknown) {
  const chain: Record<string, AnyMock> = {};
  chain.exec = jest.fn().mockResolvedValue(resolved);
  chain.lean = jest.fn(() => chain);
  chain.sort = jest.fn(() => chain);
  chain.skip = jest.fn(() => chain);
  chain.limit = jest.fn(() => chain);
  return chain;
}

function routineFake(overrides: Record<string, unknown> = {}) {
  const generatedAt = new Date('2026-01-01T00:00:00.000Z');
  return {
    _id: { toString: () => 'routine-42' },
    userId: 7,
    skinType: 'II',
    amSteps: [{ order: 1, activeIngredient: 'Vitamin C' }],
    pmSteps: [{ order: 1, activeIngredient: 'Retinol' }],
    conflicts: [],
    generatedAt,
    lastUpdatedAt: new Date('2026-02-01T00:00:00.000Z'),
    save: jest.fn().mockImplementation(function (this: unknown) {
      return Promise.resolve(this);
    }),
    ...overrides,
  };
}

describe('RoutinesService — historique & suivi journalier', () => {
  let routineModel: Record<string, AnyMock>;
  let historyModel: Record<string, AnyMock>;
  let progressModel: Record<string, AnyMock>;
  let service: RoutinesService;
  let findOneChain: ReturnType<typeof chainable>;

  const recommendationService = {
    generateAmSteps: jest.fn().mockReturnValue([{ order: 1 }]),
    generatePmSteps: jest.fn().mockReturnValue([{ order: 1 }]),
  };
  const conflictDetectorService = {
    detectConflicts: jest.fn().mockReturnValue([]),
    hasHighSeverityConflict: jest.fn().mockReturnValue(false),
  };
  const conflictProducerService = {
    publishHighConflict: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    findOneChain = chainable(null);
    routineModel = {
      findOne: jest.fn(() => findOneChain),
      findOneAndUpdate: jest.fn().mockResolvedValue(routineFake()),
    };
    historyModel = {
      create: jest.fn().mockResolvedValue({}),
      find: jest.fn(() => chainable([])),
      countDocuments: jest.fn(() => chainable(0)),
    };
    progressModel = {
      find: jest.fn(() => chainable([])),
      findOneAndUpdate: jest.fn().mockResolvedValue({}),
    };
    service = new RoutinesService(
      routineModel as never,
      historyModel as never,
      progressModel as never,
      recommendationService as never,
      conflictDetectorService as never,
      conflictProducerService as never,
    );
  });

  // ── Génération & génération de l'historique ────────────────────
  it('archive la version précédente lors d’une régénération', async () => {
    findOneChain = chainable(routineFake());
    routineModel.findOne.mockImplementation(() => findOneChain);

    await service.generateRoutine({
      userId: 7,
      skinType: 'III',
      skinScore: 60,
      realAge: 30,
      skinAge: 32,
    });

    expect(historyModel.create).toHaveBeenCalledTimes(1);
    expect(historyModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, reason: 'REGENERATED', routineId: 'routine-42' }),
    );
  });

  it('n’archive rien à la première génération', async () => {
    await service.generateRoutine({
      userId: 7,
      skinType: 'III',
      skinScore: 60,
      realAge: 30,
      skinAge: 32,
    });
    expect(historyModel.create).not.toHaveBeenCalled();
  });

  it('garde generatedAt invariant (pas de réinitialisation à la régénération)', async () => {
    findOneChain = chainable(routineFake());
    routineModel.findOne.mockImplementation(() => findOneChain);

    await service.generateRoutine({
      userId: 7,
      skinType: 'III',
      skinScore: 60,
      realAge: 30,
      skinAge: 32,
    });

    const payload = routineModel.findOneAndUpdate.mock.calls[0][1];
    expect(payload.$set).not.toHaveProperty('generatedAt');
    expect(payload.$setOnInsert).toEqual({
      userId: 7,
      generatedAt: expect.any(Date),
    });
  });

  it('archive avant une édition manuelle et un changement de phototype', async () => {
    findOneChain = chainable(routineFake());
    routineModel.findOne.mockImplementation(() => findOneChain);

    await service.updateSteps(7, {
      period: 'AM',
      steps: [{ order: 1, category: 'cleanser', productName: 'X', activeIngredient: 'Y' }],
    });
    await service.updateSkinType(7, 'IV');

    expect(historyModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'MANUAL_EDIT' }),
    );
    expect(historyModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'SKIN_TYPE_UPDATE' }),
    );
  });

  it('persiste l’ordre issu du drag-and-drop et recalcule les conflits', async () => {
    const routine = routineFake();
    findOneChain = chainable(routine);
    routineModel.findOne.mockImplementation(() => findOneChain);
    const reordered = [
      { order: 1, category: 'cleanser', productName: 'B', activeIngredient: 'Y' },
      { order: 2, category: 'serum', productName: 'A', activeIngredient: 'X' },
    ];

    await service.updateSteps(7, { period: 'AM', steps: reordered as never });

    expect(routine.amSteps).toEqual(reordered);
    expect(conflictDetectorService.detectConflicts).toHaveBeenCalledWith(
      reordered,
      routine.pmSteps,
    );
    expect(routine.save).toHaveBeenCalledTimes(1);
  });

  it('rejette une séquence d’ordres dupliquée avant toute écriture MongoDB', async () => {
    const routine = routineFake();
    findOneChain = chainable(routine);
    routineModel.findOne.mockImplementation(() => findOneChain);

    await expect(
      service.updateSteps(7, {
        period: 'AM',
        steps: [
          { order: 1, category: 'cleanser', productName: 'A', activeIngredient: 'X' },
          { order: 1, category: 'serum', productName: 'B', activeIngredient: 'Y' },
        ] as never,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(routine.save).not.toHaveBeenCalled();
  });

  it('retombe sur lastUpdatedAt si une ancienne version n’a pas de generatedAt', async () => {
    findOneChain = chainable(routineFake({ generatedAt: undefined }));
    routineModel.findOne.mockImplementation(() => findOneChain);

    await service.generateRoutine({
      userId: 7,
      skinType: 'III',
      skinScore: 60,
      realAge: 30,
      skinAge: 32,
    });

    expect(historyModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ generatedAt: new Date('2026-02-01T00:00:00.000Z') }),
    );
  });

  // ── Historic pagination & ownership ────────────────────────────
  it('l’historique est toujours filtré par userId et paginé', async () => {
    const chain = chainable([{ reason: 'REGENERATED' }]);
    historyModel.find.mockReturnValue(chain);
    historyModel.countDocuments.mockReturnValue(chainable(21));

    const result = await service.findHistory(7, 2, 10);

    expect(historyModel.find).toHaveBeenCalledWith({ userId: 7 });
    expect(chain.skip).toHaveBeenCalledWith(10);
    expect(chain.limit).toHaveBeenCalledWith(10);
    expect(result).toEqual({
      content: [{ reason: 'REGENERATED' }],
      page: 2,
      limit: 10,
      totalElements: 21,
      totalPages: 3,
    });
  });

  it('borne la taille de page pour éviter un extract massif', async () => {
    const chain = chainable([]);
    historyModel.find.mockReturnValue(chain);
    historyModel.countDocuments.mockReturnValue(chainable(0));

    await service.findHistory(7, 0, 10_000);

    expect(chain.skip).toHaveBeenCalledWith(0);
    expect(chain.limit).toHaveBeenCalledWith(100);
  });

  // ── Suivi journalier ───────────────────────────────────────────
  it('rejette une date calendaire impossible (2026-02-31)', async () => {
    await expect(service.findProgress(7, '2026-02-31')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(progressModel.find).not.toHaveBeenCalled();
  });

  it('filtre le suivi par propriétaire, date et période', async () => {
    await service.findProgress(7, '2026-11-19', 'AM');
    expect(progressModel.find).toHaveBeenCalledWith({
      userId: 7,
      date: '2026-11-19',
      period: 'AM',
    });
  });

  it('refuse d’attacher un suivi à la routine d’un autre utilisateur', async () => {
    findOneChain = chainable(routineFake());
    routineModel.findOne.mockImplementation(() => findOneChain);

    await expect(
      service.upsertProgress(7, {
        date: '2026-11-19',
        period: 'AM',
        routineId: 'routine-d-autrui',
        completedStepOrders: [1],
        totalSteps: 2,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(progressModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('recalcule completed et déduplique les étapes côté serveur', async () => {
    findOneChain = chainable(routineFake());
    routineModel.findOne.mockImplementation(() => findOneChain);

    await service.upsertProgress(7, {
      date: '2026-11-19',
      period: 'AM',
      routineId: 'routine-42',
      completedStepOrders: [2, 1, 2],
      totalSteps: 2,
    });

    const [, update] = progressModel.findOneAndUpdate.mock.calls[0];
    expect(update.$set.completedStepOrders).toEqual([1, 2]);
    expect(update.$set.completed).toBe(true);
    expect(progressModel.findOneAndUpdate).toHaveBeenCalledWith(
      { userId: 7, date: '2026-11-19', period: 'AM' },
      expect.anything(),
      expect.objectContaining({ upsert: true }),
    );
  });

  it('ne marque pas comme complet un suivi incomplet', async () => {
    findOneChain = chainable(routineFake());
    routineModel.findOne.mockImplementation(() => findOneChain);

    await service.upsertProgress(7, {
      date: '2026-11-19',
      period: 'PM',
      routineId: 'routine-42',
      completedStepOrders: [1],
      totalSteps: 3,
    });

    expect(progressModel.findOneAndUpdate.mock.calls[0][1].$set.completed).toBe(false);
  });

  it('calcule une série continue ancrée sur aujourd’hui ou hier', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const d = (offset: number) => {
      const date = new Date(`${today}T00:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + offset);
      return date.toISOString().slice(0, 10);
    };
    progressModel.find.mockReturnValue(
      chainable([
        { date: d(0), completed: true },
        { date: d(-1), completed: true },
        { date: d(-2), completed: true },
        { date: d(-5), completed: false },
      ]),
    );

    const summary = await service.getProgressSummary(7);

    expect(summary.currentStreak).toBe(3);
    expect(summary.completedDays).toBe(3);
    expect(summary.completedPeriods).toBe(3);
    expect(summary.totalEntries).toBe(4);
    expect(summary.completionRate).toBe(0.75);
  });

  it('renvoie une synthèse à zéro sans données', async () => {
    const summary = await service.getProgressSummary(7);
    expect(summary).toEqual(
      expect.objectContaining({
        userId: 7,
        totalEntries: 0,
        currentStreak: 0,
        completionRate: 0,
        lastActivityDate: null,
      }),
    );
  });
});
