import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  Query,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiBody,
} from '@nestjs/swagger';
import { RoutinesService } from './routines.service';
import { GenerateRoutineDto } from './dto/generate-routine.dto';
import { UpdateStepsDto } from './dto/update-steps.dto';
import {
  AddStepDto,
  DeleteStepQueryDto,
  StepOrderPipe,
} from './dto/add-step.dto';
import { HistoryQueryDto } from './dto/routine-history.dto';
import {
  ProgressQueryDto,
  UpsertProgressDto,
} from './dto/routine-progress.dto';
import { CurrentUserParam } from '../auth/current-user.decorator';
import { CurrentUser } from '../auth/current-user.interface';

/**
 * Contrôleur REST exposant les endpoints de gestion des routines.
 *
 * Base path : /routines
 * Ces routes sont figées par le contrat d'API SkinBeauty —
 * profil-ms les appelle via OpenFeign avec exactement ces chemins.
 */
@ApiTags('routines')
@Controller('routines')
export class RoutinesController {
  constructor(private readonly routinesService: RoutinesService) {}

  // ─── POST /routines/generate ────────────────────────────────
  @Post('generate')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Génère ou régénère une routine AM/PM personnalisée',
    description:
      'Appelle le moteur IA, détecte les conflits, sauvegarde en MongoDB. ' +
      'Publie dans conflit_detecte_queue si un conflit HIGH est détecté.',
  })
  @ApiBody({ type: GenerateRoutineDto })
  @ApiResponse({ status: 201, description: 'Routine générée avec succès' })
  @ApiResponse({ status: 400, description: 'Payload invalide' })
  async generate(@Body() dto: GenerateRoutineDto) {
    return this.routinesService.generateRoutine(dto);
  }

  // ─── GET /routines ──────────────────────────────────────────
  @Get()
  @ApiOperation({
    summary: 'Liste toutes les routines',
    description: 'Usage admin/démo — retourne toutes les routines en base.',
  })
  @ApiResponse({ status: 200, description: 'Liste des routines' })
  async findAll(@CurrentUserParam() currentUser: CurrentUser) {
    if (!currentUser.admin) {
      throw new ForbiddenException('Le listing global est réservé aux administrateurs');
    }
    return this.routinesService.findAll();
  }

  // ─── GET /routines/user/:userId ─────────────────────────────
  // IMPORTANT : cette route doit être AVANT /routines/:id
  // sinon Express interpréterait "user" comme un :id
  @Get('user/:userId')
  @ApiOperation({
    summary: "Retourne la routine complète d'un utilisateur (AM + PM + conflits)",
  })
  @ApiParam({ name: 'userId', type: Number, description: 'ID utilisateur profil-ms' })
  @ApiResponse({ status: 200, description: 'Routine trouvée' })
  @ApiResponse({ status: 404, description: "Aucune routine pour cet utilisateur" })
  async findByUserId(@Param('userId', ParseIntPipe) userId: number) {
    return this.routinesService.findByUserId(userId);
  }

  // ─── GET /routines/user/:userId/conflicts ───────────────────
  @Get('user/:userId/conflicts')
  @ApiOperation({
    summary: "Retourne uniquement les conflits d'ingrédients d'un utilisateur",
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, description: 'Liste des conflits détectés' })
  @ApiResponse({ status: 404, description: 'Routine introuvable' })
  async findConflicts(@Param('userId', ParseIntPipe) userId: number) {
    return this.routinesService.findConflictsByUserId(userId);
  }

  // ─── GET /routines/user/:userId/history ─────────────────────
  @Get('user/:userId/history')
  @ApiOperation({
    summary: 'Historique paginé des versions suppléées de la routine',
    description:
      'Instantanés immuables créés lors des régénérations, éditions et changements de phototype. ' +
      'Le userId du chemin est vérifié contre le « sub » par le garde global (IDOR bloqué).',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, description: 'Page de l’historique' })
  @ApiResponse({ status: 403, description: 'Accès à une autre identité' })
  async findHistory(
    @Param('userId', ParseIntPipe) userId: number,
    @Query() query: HistoryQueryDto,
  ) {
    return this.routinesService.findHistory(userId, query.page, query.limit);
  }

  // ─── GET /routines/user/:userId/progress ────────────────────
  @Get('user/:userId/progress')
  @ApiOperation({
    summary: 'Suivi journalier (filtres optionnels date et period)',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, description: 'Entrées de suivi' })
  @ApiResponse({ status: 400, description: 'Date invalide' })
  @ApiResponse({ status: 403, description: 'Accès à une autre identité' })
  async findProgress(
    @Param('userId', ParseIntPipe) userId: number,
    @Query() query: ProgressQueryDto,
  ) {
    return this.routinesService.findProgress(userId, query.date, query.period);
  }

  // ─── POST /routines/user/:userId/progress ───────────────────
  @Post('user/:userId/progress')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Enregistre ou met à jour le suivi d’un jour et d’une période',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 201, description: 'Suivi enregistré' })
  @ApiResponse({ status: 400, description: 'Payload ou routineId invalide' })
  @ApiResponse({ status: 403, description: 'Accès à une autre identité' })
  async upsertProgress(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: UpsertProgressDto,
  ) {
    return this.routinesService.upsertProgress(userId, dto);
  }

  // ─── GET /routines/user/:userId/progress/summary ────────────
  @Get('user/:userId/progress/summary')
  @ApiOperation({ summary: 'Synthèse du suivi (série, taux de complétion)' })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, description: 'Synthèse du suivi' })
  @ApiResponse({ status: 403, description: 'Accès à une autre identité' })
  async getProgressSummary(@Param('userId', ParseIntPipe) userId: number) {
    return this.routinesService.getProgressSummary(userId);
  }

  // ─── PUT /routines/user/:userId/steps ───────────────────────
  @Put('user/:userId/steps')
  @ApiOperation({
    summary: "Met à jour manuellement les étapes AM ou PM d'un utilisateur",
    description: "Les conflits sont recalculés après la mise à jour.",
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiBody({ type: UpdateStepsDto })
  @ApiResponse({ status: 200, description: 'Étapes mises à jour' })
  @ApiResponse({ status: 404, description: 'Routine introuvable' })
  async updateSteps(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: UpdateStepsDto,
  ) {
    return this.routinesService.updateSteps(userId, dto);
  }

  // ─── POST /routines/user/:userId/steps ──────────────────────
  @Post('user/:userId/steps')
  @ApiOperation({
    summary: 'Ajoute une étape à la période AM ou PM',
    description:
      "L'ordre est calculé côté serveur (fin de la période). " +
      'Les conflits sont recalculés comme pour le remplacement complet.',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiBody({ type: AddStepDto })
  @ApiResponse({ status: 201, description: 'Étape ajoutée' })
  @ApiResponse({ status: 400, description: 'Payload invalide' })
  @ApiResponse({ status: 404, description: 'Routine introuvable' })
  async addStep(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: AddStepDto,
  ) {
    return this.routinesService.addStep(userId, dto);
  }

  // ─── DELETE /routines/user/:userId/steps/:order ─────────────
  @Delete('user/:userId/steps/:order')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Supprime l'étape d'un ordre donné et réindexe la période",
    description:
      "La query `period` (AM|PM) est optionnelle : sans elle, l'ordre est résolu " +
      'dans AM puis dans PM. Les conflits sont recalculés après suppression.',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiParam({ name: 'order', type: Number, description: "Ordre métier de l'étape" })
  @ApiResponse({ status: 200, description: 'Étape supprimée et ordres réindexés' })
  @ApiResponse({ status: 400, description: 'Ordre invalide ou introuvable' })
  @ApiResponse({ status: 404, description: 'Routine introuvable' })
  async removeStep(
    @Param('userId', ParseIntPipe) userId: number,
    @Param('order', StepOrderPipe) order: number,
    @Query() query: DeleteStepQueryDto,
  ) {
    return this.routinesService.removeStep(userId, order, query.period);
  }

  // ─── DELETE /routines/user/:userId ──────────────────────────
  @Delete('user/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Supprime la routine d'un utilisateur" })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, description: 'Routine supprimée' })
  @ApiResponse({ status: 404, description: 'Routine introuvable' })
  async deleteByUserId(@Param('userId', ParseIntPipe) userId: number) {
    return this.routinesService.deleteByUserId(userId);
  }

  // ─── GET /routines/:id ──────────────────────────────────────
  // Cette route est en DERNIER pour ne pas capturer "user" ou "generate"
  @Get(':id')
  @ApiOperation({
    summary: 'Récupère une routine par son _id MongoDB',
  })
  @ApiParam({ name: 'id', type: String, description: 'ObjectId MongoDB' })
  @ApiResponse({ status: 200, description: 'Routine trouvée' })
  @ApiResponse({ status: 404, description: '_id introuvable' })
  async findById(@Param('id') id: string, @CurrentUserParam() currentUser: CurrentUser) {
    const routine = await this.routinesService.findById(id);
    // L'ID Mongo n'est pas un userId : on vérifie la propriété APRÈS lecture.
    // Un admin ne contourne pas cette règle (pas d'accès vertical aux données privées).
    if (routine.userId !== currentUser.profileId) {
      throw new ForbiddenException(
        'Accès refusé : cette routine appartient à un autre utilisateur',
      );
    }
    return routine;
  }
}
