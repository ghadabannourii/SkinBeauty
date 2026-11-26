import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/** Catégories autorisées pour une étape (identiques au schéma Mongo). */
export const ROUTINE_STEP_CATEGORIES = [
  'cleanser',
  'serum',
  'moisturizer',
  'sunscreen',
  'treatment',
  'toner',
] as const;

/** Normalise une Chaîne reçue du client avant validation. */
const Trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/**
 * Pipe strict pour l'ordre du chemin : contrairement à ParseIntPipe, refuse
 * « 2.5 », « 2abc » et les valeurs Non sûres au lieu de les tronquer.
 */
@Injectable()
export class StepOrderPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    if (!/^\d+$/.test(value)) {
      throw new BadRequestException('order doit être un entier positif');
    }
    const order = Number(value);
    if (!Number.isSafeInteger(order) || order < 1) {
      throw new BadRequestException('order doit être un entier positif');
    }
    return order;
  }
}

/**
 * Corps de POST /routines/user/:userId/steps.
 *
 * L'ordre n'est VOLONTAIREMENT pas accepté : il est calculé par le service
 * (dernière position de la période + 1). Les champs inconnus sont rejetés par
 * le ValidationPipe global (forbidNonWhitelisted).
 */
export class AddStepDto {
  @ApiProperty({ enum: ['AM', 'PM'], example: 'PM' })
  @IsEnum(['AM', 'PM'], { message: "period doit être 'AM' ou 'PM'" })
  period: 'AM' | 'PM';

  @ApiProperty({ enum: ROUTINE_STEP_CATEGORIES, example: 'serum' })
  @IsEnum(ROUTINE_STEP_CATEGORIES, {
    message: `category doit être l'une de : ${ROUTINE_STEP_CATEGORIES.join(', ')}`,
  })
  category: string;

  @ApiProperty({ description: 'Nom du produit', example: 'Sérum niacinamide' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'productName ne peut pas être vide' })
  @MaxLength(120)
  productName: string;

  @ApiProperty({
    description: 'Ingrédient actif principal',
    example: 'Niacinamide',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'activeIngredient ne peut pas être vide' })
  @MaxLength(80)
  activeIngredient: string;

  @ApiPropertyOptional({
    description: "Notes d'application",
    example: 'Appliquer sur peau propre',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

/**
 * Query de DELETE /routines/user/:userId/steps/:order.
 *
 * `period` est optionnel pour rester compatible avec l'endpoint nu documenté :
 * sans période explicite, le service choisit AM si l'ordre y existe, sinon PM.
 */
export class DeleteStepQueryDto {
  @ApiPropertyOptional({ enum: ['AM', 'PM'], example: 'AM' })
  @IsOptional()
  @IsEnum(['AM', 'PM'], { message: "period doit être 'AM' ou 'PM'" })
  period?: 'AM' | 'PM';
}
