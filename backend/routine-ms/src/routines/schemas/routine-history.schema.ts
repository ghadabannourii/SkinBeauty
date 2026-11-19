import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import {
  IngredientConflict,
  IngredientConflictSchema,
  RoutineStep,
  RoutineStepSchema,
} from './routine.schema';

/** Version du moteur déterministe — incrémentée quand les règles changent. */
export const RULE_ENGINE_VERSION = 'rule-engine-v1';

/** Raison pour laquelle une version de routine a été archivée dans l'historique. */
export type HistoryReason = 'REGENERATED' | 'MANUAL_EDIT' | 'SKIN_TYPE_UPDATE';

export type RoutineHistoryDocument = HydratedDocument<RoutineHistory>;

/**
 * Instantané (snapshot) d'une version de routine SUPPLANTÉE.
 *
 * La routine courante reste dans la collection `routines` (1 doc / userId) ;
 * dès qu'une régénération, une édition manuelle ou un changement de phototype
 * la remplace, l'ancienne version est copiée ici. On obtient ainsi un vrai
 * historique immuable, sans toucher au contrat existant des routes /routines.
 */
@Schema({ collection: 'routine_histories', timestamps: false })
export class RoutineHistory {
  /** Propriétaire — toujours le profileId issu du « sub » (index de requête). */
  @Prop({ required: true, index: true })
  userId: number;

  /** _id MongoDB de la routine à laquelle appartenait ce snapshot. */
  @Prop({ required: true })
  routineId: string;

  @Prop({ required: true })
  skinType: string;

  @Prop({ type: [RoutineStepSchema], default: [] })
  amSteps: RoutineStep[];

  @Prop({ type: [RoutineStepSchema], default: [] })
  pmSteps: RoutineStep[];

  @Prop({ type: [IngredientConflictSchema], default: [] })
  conflicts: IngredientConflict[];

  @Prop({
    required: true,
    enum: ['REGENERATED', 'MANUAL_EDIT', 'SKIN_TYPE_UPDATE'],
  })
  reason: HistoryReason;

  /** Version du moteur de règles ayant produit cette version. */
  @Prop({ required: true, default: RULE_ENGINE_VERSION })
  ruleVersion: string;

  /** Date de génération de CETTE version (héritée de la routine archivée). */
  @Prop({ required: true })
  generatedAt: Date;

  /** Date à laquelle cette version a été remplacée. */
  @Prop({ required: true })
  archivedAt: Date;
}

export const RoutineHistorySchema = SchemaFactory.createForClass(RoutineHistory);

// Requêtes toujours filtrées par propriétaire puis triées du plus récent au plus ancien.
RoutineHistorySchema.index({ userId: 1, archivedAt: -1 });
