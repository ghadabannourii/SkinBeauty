import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type RoutineDailyProgressDocument = HydratedDocument<RoutineDailyProgress>;

/** Pattern d'une date calendarisée UTC — YYYY-MM-DD (sans fuseau ambigu). */
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Suivi journalier d'exécution d'une routine, par jour ET par période.
 *
 * Une seule entrée par (userId, date, period) : on MET À JOUR l'entrée
 * existante, on n'en créé pas une nouvelle à chaque case cochée. L'unicité
 * composée est garantie par un index MongoDB, pas seulement par le code.
 */
@Schema({ collection: 'routine_daily_progress', timestamps: true })
export class RoutineDailyProgress {
  /** Propriétaire — profileId issu du « sub » Keycloak. */
  @Prop({ required: true, index: true })
  userId: number;

  @Prop({ required: true })
  routineId: string;

  /** Date UTC au format YYYY-MM-DD. */
  @Prop({ required: true, match: DATE_PATTERN })
  date: string;

  @Prop({ required: true, enum: ['AM', 'PM'] })
  period: 'AM' | 'PM';

  /** Ordres des étapes effectivement appliquées ce jour-là. */
  @Prop({ type: [Number], default: [] })
  completedStepOrders: number[];

  /** Nombre d'étapes prévues pour cette période au moment du suivi. */
  @Prop({ required: true, min: 0 })
  totalSteps: number;

  /** Vrai quand toutes les étapes prévues ont été appliquées. */
  @Prop({ required: true, default: false })
  completed: boolean;

  /** Horodatage de la dernière cochage (géré par `timestamps`). */
  createdAt?: Date;
  updatedAt?: Date;
}

export const RoutineDailyProgressSchema =
  SchemaFactory.createForClass(RoutineDailyProgress);

// Unicité réelle côté base : un seul suivi par (propriétaire, jour, période).
RoutineDailyProgressSchema.index(
  { userId: 1, date: 1, period: 1 },
  { unique: true },
);
// Index de lecture : historique d'un utilisateur, du plus récent au plus ancien.
RoutineDailyProgressSchema.index({ userId: 1, date: -1 });
