import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { DATE_PATTERN } from '../schemas/routine-daily-progress.schema';

/** Filtres optionnels de lecture du suivi journalier. */
export class ProgressQueryDto {
  @ApiPropertyOptional({ description: 'Jour au format YYYY-MM-DD', example: '2026-11-19' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'date doit être au format YYYY-MM-DD' })
  date?: string;

  @ApiPropertyOptional({ enum: ['AM', 'PM'] })
  @IsOptional()
  @IsEnum(['AM', 'PM'])
  period?: 'AM' | 'PM';
}

/**
 * Enregistre / met à jour le suivi d'une période pour un jour donné.
 * Le `userId` n'est JAMAIS accepté ici : il vient du chemin, donc du « sub ».
 */
export class UpsertProgressDto {
  @ApiProperty({ description: 'Jour au format YYYY-MM-DD (UTC)', example: '2026-11-19' })
  @Matches(DATE_PATTERN, { message: 'date doit être au format YYYY-MM-DD' })
  date: string;

  @ApiProperty({ enum: ['AM', 'PM'] })
  @IsEnum(['AM', 'PM'])
  period: 'AM' | 'PM';

  @ApiProperty({ description: '_id MongoDB de la routine suivie' })
  @IsString()
  routineId: string;

  @ApiProperty({ description: "Ordres des étapes appliquées", type: [Number] })
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  completedStepOrders: number[];

  @ApiProperty({ description: "Nombre d'étapes prévues pour la période", minimum: 0 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  totalSteps: number;
}
