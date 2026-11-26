import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Routine, RoutineDocument } from './schemas/routine.schema';
import {
  HistoryReason,
  RULE_ENGINE_VERSION,
  RoutineHistory,
  RoutineHistoryDocument,
} from './schemas/routine-history.schema';
import {
  RoutineDailyProgress,
  RoutineDailyProgressDocument,
} from './schemas/routine-daily-progress.schema';
import { GenerateRoutineDto } from './dto/generate-routine.dto';
import { UpdateStepsDto } from './dto/update-steps.dto';
import { AddStepDto } from './dto/add-step.dto';
import { UpsertProgressDto } from './dto/routine-progress.dto';
import { RecommendationService } from '../ai-engine/recommendation.service';
import { ConflictDetectorService } from '../ai-engine/conflict-detector.service';
import { ConflictProducerService } from '../messaging/conflict-producer.service';

/**
 * Service métier principal pour la gestion des routines de soin.
 *
 * Responsabilités :
 *   - CRUD complet sur les documents Routine (MongoDB)
 *   - Orchestration du moteur IA : génération + détection de conflits
 *   - Publication RabbitMQ si conflit HIGH détecté
 */
@Injectable()
export class RoutinesService {
  private readonly logger = new Logger(RoutinesService.name);

  constructor(
    @InjectModel(Routine.name)
    private readonly routineModel: Model<RoutineDocument>,

    @InjectModel(RoutineHistory.name)
    private readonly historyModel: Model<RoutineHistoryDocument>,

    @InjectModel(RoutineDailyProgress.name)
    private readonly progressModel: Model<RoutineDailyProgressDocument>,

    private readonly recommendationService: RecommendationService,
    private readonly conflictDetectorService: ConflictDetectorService,

    // forwardRef nécessaire car MessagingModule et RoutinesModule se référencent mutuellement
    @Inject(forwardRef(() => ConflictProducerService))
    private readonly conflictProducerService: ConflictProducerService,
  ) {}

  // ══════════════════════════════════════════════════════════════
  // GÉNÉRATION DE ROUTINE (logique cœur)
  // ══════════════════════════════════════════════════════════════

  /**
   * Génère (ou régénère) une routine complète pour un utilisateur.
   *
   * Workflow :
   *   1. Appel au moteur IA → étapes AM + PM
   *   2. Détection des conflits d'ingrédients
   *   3. Upsert MongoDB (crée ou remplace la routine existante)
   *   4. Si conflit HIGH → publication dans conflit_detecte_queue
   *
   * @param dto  Payload contenant userId, skinType, skinScore, realAge, skinAge
   * @returns    La routine complète persistée
   */
  async generateRoutine(dto: GenerateRoutineDto): Promise<RoutineDocument> {
    this.logger.log(
      `Génération de routine pour userId=${dto.userId}, skinType=${dto.skinType}, skinScore=${dto.skinScore}`,
    );

    // ─── 1. Génération des étapes via le moteur IA ───────────────
    const amSteps = this.recommendationService.generateAmSteps(
      dto.skinType,
      dto.skinScore,
    );
    const pmSteps = this.recommendationService.generatePmSteps(
      dto.skinType,
      dto.skinScore,
    );

    // ─── 2. Détection des conflits ───────────────────────────────
    const conflicts = this.conflictDetectorService.detectConflicts(
      amSteps,
      pmSteps,
    );

    if (conflicts.length > 0) {
      this.logger.warn(
        `${conflicts.length} conflit(s) détecté(s) pour userId=${dto.userId}`,
      );
    }

    // ─── 3. Archivage de l'ancienne version + upsert MongoDB ────
    // On copie la version suppléée AVANT de l'écraser : l'historique est immuable.
    const previous = await this.routineModel.findOne({ userId: dto.userId }).exec();
    if (previous) {
      await this.archiveVersion(previous, 'REGENERATED');
    }

    const now = new Date();
    // `generatedAt` est INVARIANT après la première génération : $setOnInsert
    // l'écrit uniquement lors de la création (corrige le bug noté dans AI_AUDIT).
    const routine = await this.routineModel.findOneAndUpdate(
      { userId: dto.userId },
      {
        $set: {
          skinType: dto.skinType,
          amSteps,
          pmSteps,
          conflicts,
          lastUpdatedAt: now,
        },
        $setOnInsert: { userId: dto.userId, generatedAt: now },
      },
      { new: true, upsert: true, runValidators: true },
    );

    // ─── 4. Publication RabbitMQ si conflit HIGH ─────────────────
    if (this.conflictDetectorService.hasHighSeverityConflict(conflicts)) {
      this.logger.warn(
        `Conflit HIGH détecté — publication dans conflit_detecte_queue pour userId=${dto.userId}`,
      );
      await this.conflictProducerService.publishHighConflict(
        dto.userId,
        (routine._id as unknown as string).toString(),
        conflicts,
      );
    }

    return routine;
  }

  // ══════════════════════════════════════════════════════════════
  // LECTURE
  // ══════════════════════════════════════════════════════════════

  /**
   * Retourne toutes les routines (usage admin/démo).
   */
  async findAll(): Promise<RoutineDocument[]> {
    return this.routineModel.find().exec();
  }

  /**
   * Retourne une routine par son _id MongoDB.
   * @throws NotFoundException si l'_id n'existe pas
   */
  async findById(id: string): Promise<RoutineDocument> {
    const routine = await this.routineModel.findById(id).exec();
    if (!routine) {
      throw new NotFoundException(`Routine avec l'id '${id}' introuvable`);
    }
    return routine;
  }

  /**
   * Retourne la routine complète d'un utilisateur par son userId.
   * @throws NotFoundException si aucune routine n'existe pour cet utilisateur
   */
  async findByUserId(userId: number): Promise<RoutineDocument> {
    const routine = await this.routineModel.findOne({ userId }).exec();
    if (!routine) {
      throw new NotFoundException(
        `Aucune routine trouvée pour l'utilisateur ${userId}`,
      );
    }
    return routine;
  }

  /**
   * Retourne uniquement les conflits de la routine d'un utilisateur.
   * @throws NotFoundException si la routine n'existe pas
   */
  async findConflictsByUserId(userId: number) {
    const routine = await this.findByUserId(userId);
    return routine.conflicts;
  }

  // ══════════════════════════════════════════════════════════════
  // MISE À JOUR
  // ══════════════════════════════════════════════════════════════

  /**
   * Met à jour manuellement les étapes AM ou PM d'un utilisateur.
   * Après la mise à jour, les conflits sont recalculés et la publication
   * RabbitMQ est déclenchée si nécessaire.
   *
   * @param userId  ID de l'utilisateur
   * @param dto     Contient period ('AM'|'PM') et les nouvelles étapes
   */
  async updateSteps(
    userId: number,
    dto: UpdateStepsDto,
  ): Promise<RoutineDocument> {
    // Le drag-and-drop du frontend renvoie une séquence 1..n sans doublon.
    // Refuser toute autre séquence évite un ordre ambigu persisté en MongoDB.
    const orders = dto.steps.map((step) => step.order);
    if (orders.some((order, index) => order !== index + 1)) {
      throw new BadRequestException(
        'orders doit être une séquence unique et consécutive commençant à 1',
      );
    }

    const routine = await this.findByUserId(userId);
    // On archive l'état avant édition pour retraçable la modification manuelle.
    await this.archiveVersion(routine, 'MANUAL_EDIT');

    // Mise à jour du tableau correspondant à la période
    if (dto.period === 'AM') {
      routine.amSteps = dto.steps as any;
    } else {
      routine.pmSteps = dto.steps as any;
    }

    // Recalcul des conflits après modification
    routine.conflicts = this.conflictDetectorService.detectConflicts(
      routine.amSteps,
      routine.pmSteps,
    ) as any;

    routine.lastUpdatedAt = new Date();
    const saved = await routine.save();

    // Publication si nouveau conflit HIGH
    if (this.conflictDetectorService.hasHighSeverityConflict(routine.conflicts)) {
      await this.conflictProducerService.publishHighConflict(
        userId,
        (saved._id as unknown as string).toString(),
        routine.conflicts,
      );
    }

    return saved;
  }

  /**
   * Ajoute une étape en fin de période AM ou PM.
   * L'ordre n'est jamais fourni par le client : il est calculé ici pour
   * garantir une séquence 1..n sans doublon, comme pour updateSteps().
   */
  async addStep(userId: number, dto: AddStepDto): Promise<RoutineDocument> {
    const routine = await this.findByUserId(userId);
    await this.archiveVersion(routine, 'MANUAL_EDIT');

    const steps = dto.period === 'AM' ? routine.amSteps : routine.pmSteps;
    steps.push({
      order: steps.length + 1,
      category: dto.category,
      productName: dto.productName,
      activeIngredient: dto.activeIngredient,
      notes: dto.notes ?? '',
    } as any);

    // Même recalcul que PUT /steps : AM + PM sont analysés ensemble.
    routine.conflicts = this.conflictDetectorService.detectConflicts(
      routine.amSteps,
      routine.pmSteps,
    ) as any;

    routine.lastUpdatedAt = new Date();
    const saved = await routine.save();

    if (this.conflictDetectorService.hasHighSeverityConflict(routine.conflicts)) {
      await this.conflictProducerService.publishHighConflict(
        userId,
        (saved._id as unknown as string).toString(),
        routine.conflicts,
      );
    }

    return saved;
  }

  /**
   * Supprime l'étape située à `order` puis réindexe la période concernée.
   * Sans `period` explicite, on résout l'ordre dans AM d'abord, puis dans PM
   * (l'endpoint historique `/steps/:order` ne porte pas de période).
   */
  async removeStep(
    userId: number,
    order: number,
    period?: 'AM' | 'PM',
  ): Promise<RoutineDocument> {
    if (!Number.isInteger(order) || order < 1) {
      throw new BadRequestException('order doit être un entier positif');
    }

    const routine = await this.findByUserId(userId);
    const resolvedPeriod: 'AM' | 'PM' =
      period ?? (order <= routine.amSteps.length ? 'AM' : 'PM');
    const steps =
      resolvedPeriod === 'AM' ? routine.amSteps : routine.pmSteps;

    if (order > steps.length) {
      throw new BadRequestException(
        `Aucune étape ${resolvedPeriod} à l'ordre ${order}`,
      );
    }

    await this.archiveVersion(routine, 'MANUAL_EDIT');

    steps.splice(order - 1, 1);
    // Réindexation 1..n : les ordres métier restent persistés, sans trou.
    steps.forEach((step, index) => {
      const mutable = step as any;
      if (typeof mutable.set === 'function') {
        mutable.set('order', index + 1);
      } else {
        mutable.order = index + 1;
      }
    });

    routine.conflicts = this.conflictDetectorService.detectConflicts(
      routine.amSteps,
      routine.pmSteps,
    ) as any;

    routine.lastUpdatedAt = new Date();
    const saved = await routine.save();

    if (this.conflictDetectorService.hasHighSeverityConflict(routine.conflicts)) {
      await this.conflictProducerService.publishHighConflict(
        userId,
        (saved._id as unknown as string).toString(),
        routine.conflicts,
      );
    }

    return saved;
  }

  /**
   * Met à jour le skinType d'un utilisateur et réajuste l'écran solaire.
   * Appelé par le consumer profil_maj_queue (RabbitMQ).
   *
   * @param userId      ID de l'utilisateur
   * @param newSkinType Nouveau type Fitzpatrick
   */
  async updateSkinType(
    userId: number,
    newSkinType: string,
  ): Promise<RoutineDocument> {
    const routine = await this.findByUserId(userId);
    await this.archiveVersion(routine, 'SKIN_TYPE_UPDATE');

    this.logger.log(
      `Mise à jour skinType userId=${userId} : ${routine.skinType} → ${newSkinType}`,
    );

    // Régénération des étapes AM (l'écran solaire dépend du skinType)
    // On conserve le skinScore précédent — on le recalcule à partir des étapes existantes
    // Convention : si Rétinol dans PM → skinScore < 50, sinon > 50
    const haRetinol = routine.pmSteps.some(
      (s) => s.activeIngredient === 'Retinol',
    );
    const inferredSkinScore = haRetinol ? 40 : 65;

    routine.skinType = newSkinType;
    routine.amSteps = this.recommendationService.generateAmSteps(
      newSkinType,
      inferredSkinScore,
    ) as any;

    // Recalcul des conflits
    routine.conflicts = this.conflictDetectorService.detectConflicts(
      routine.amSteps,
      routine.pmSteps,
    ) as any;

    routine.lastUpdatedAt = new Date();
    return routine.save();
  }

  // ══════════════════════════════════════════════════════════════
  // SUPPRESSION
  // ══════════════════════════════════════════════════════════════

  /**
   * Supprime la routine d'un utilisateur.
   * @throws NotFoundException si la routine n'existe pas
   */
  async deleteByUserId(userId: number): Promise<{ message: string }> {
    const result = await this.routineModel.deleteOne({ userId }).exec();
    if (result.deletedCount === 0) {
      throw new NotFoundException(
        `Aucune routine trouvée pour l'utilisateur ${userId}`,
      );
    }
    return { message: `Routine de l'utilisateur ${userId} supprimée` };
  }

  // ══════════════════════════════════════════════════════════════
  // HISTORIQUE DES VERSIONS DE ROUTINE
  // ══════════════════════════════════════════════════════════════

  /** Copie immuable de la version en cours avant qu'elle ne soit remplacée. */
  private async archiveVersion(
    routine: RoutineDocument,
    reason: HistoryReason,
  ): Promise<void> {
    await this.historyModel.create({
      userId: routine.userId,
      routineId: (routine._id as unknown as string).toString(),
      skinType: routine.skinType,
      amSteps: routine.amSteps,
      pmSteps: routine.pmSteps,
      conflicts: routine.conflicts,
      reason,
      ruleVersion: RULE_ENGINE_VERSION,
      // Les anciennes données peuvent avoir un generatedAt réinitialisé :
      // on retombe sur lastUpdatedAt plutôt que de perdre la date.
      generatedAt: routine.generatedAt ?? routine.lastUpdatedAt ?? new Date(),
      archivedAt: new Date(),
    });
    this.logger.log(
      `Historique : version userId=${routine.userId} archivée (${reason})`,
    );
  }

  /**
   * Historique paginé d'un utilisateur, du plus récent au plus ancien.
   * Le filtre `userId` est TOUJOURS présent : aucune fuite cross-user.
   */
  async findHistory(userId: number, page: number, limit: number) {
    const safePage = Math.max(1, Number.isFinite(page) ? page : 1);
    const safeLimit = Math.min(100, Math.max(1, Number.isFinite(limit) ? limit : 20));
    const [content, total] = await Promise.all([
      this.historyModel
        .find({ userId })
        .sort({ archivedAt: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .exec(),
      this.historyModel.countDocuments({ userId }).exec(),
    ]);
    return {
      content,
      page: safePage,
      limit: safeLimit,
      totalElements: total,
      totalPages: Math.ceil(total / safeLimit),
    };
  }

  // ══════════════════════════════════════════════════════════════
  // SUIVI JOURNALIER (PROGRESS)
  // ══════════════════════════════════════════════════════════════

  /** Vrai calendaire (rejette par ex. 2026-02-31 que le regex accepterait). */
  private isValidCalendarDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  private shiftDate(iso: string, days: number): string {
    const d = new Date(`${iso}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  /** Lecture du suivi, strictement filtrée par propriétaire. */
  async findProgress(userId: number, date?: string, period?: 'AM' | 'PM') {
    const filter: Record<string, unknown> = { userId };
    if (date !== undefined) {
      if (!this.isValidCalendarDate(date)) {
        throw new BadRequestException('date doit être une date calendaire YYYY-MM-DD');
      }
      filter.date = date;
    }
    if (period !== undefined) {
      filter.period = period;
    }
    return this.progressModel.find(filter).sort({ date: -1, period: 1 }).exec();
  }

  /**
   * Crée ou met à jour le suivi d'un (jour, période) pour l'utilisateur.
   * - l'ownership du routineId est vérifié (pas d'attachement à la routine d'autrui) ;
   * - `completed` est RECALCULÉ côté serveur : le client ne peut pas se déclarer
   *   « tout fait » en envoyant une valeur arbitraire.
   */
  async upsertProgress(userId: number, dto: UpsertProgressDto) {
    if (!this.isValidCalendarDate(dto.date)) {
      throw new BadRequestException('date doit être une date calendaire YYYY-MM-DD');
    }
    const routine = await this.findByUserId(userId);
    if ((routine._id as unknown as string).toString() !== dto.routineId) {
      throw new BadRequestException(
        'routineId ne correspond pas à la routine de l\'utilisateur authentifié',
      );
    }

    const uniqueOrders = [...new Set(dto.completedStepOrders)].sort((a, b) => a - b);
    const completed = dto.totalSteps > 0 && uniqueOrders.length >= dto.totalSteps;

    return this.progressModel.findOneAndUpdate(
      { userId, date: dto.date, period: dto.period },
      {
        $set: {
          routineId: dto.routineId,
          completedStepOrders: uniqueOrders,
          totalSteps: dto.totalSteps,
          completed,
        },
        $setOnInsert: { userId, date: dto.date, period: dto.period },
      },
      { new: true, upsert: true, runValidators: true },
    );
  }

  /** Synthèse honnête : volumes, jours complets et série en cours. */
  async getProgressSummary(userId: number) {
    const entries = await this.progressModel
      .find({ userId })
      .sort({ date: -1 })
      .lean()
      .exec();
    const completedPeriods = entries.filter((e) => e.completed).length;
    const completedDates = new Set(
      entries.filter((e) => e.completed).map((e) => e.date),
    );
    const totalEntries = entries.length;

    // Une journée en cours ne casse pas la série : ancrage sur aujourd'hui
    // si complet, sinon sur hier.
    const today = new Date().toISOString().slice(0, 10);
    let cursor = completedDates.has(today) ? today : this.shiftDate(today, -1);
    let currentStreak = 0;
    while (completedDates.has(cursor)) {
      currentStreak += 1;
      cursor = this.shiftDate(cursor, -1);
    }

    return {
      userId,
      totalEntries,
      completedPeriods,
      completedDays: completedDates.size,
      currentStreak,
      completionRate:
        totalEntries === 0 ? 0 : Math.round((completedPeriods / totalEntries) * 100) / 100,
      lastActivityDate: entries[0]?.date ?? null,
    };
  }
}
