import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentUser,
  JwtAuthGuard,
  Roles,
  RolesGuard,
  UserRole,
  type AuthenticatedUser,
} from '../auth';
import { ServiceType } from '../fee/domain/service-type.enum';
import { VerificationLevel } from '../limit/domain/verification-level.enum';
import { AdminConfigService } from './admin-config.service';
import {
  CreatePromotionDto,
  DeactivatePromotionDto,
  UpdatePromotionDto,
} from './dto/promotion.dto';
import { UpdateFeeRuleDto } from './dto/update-fee-rule.dto';
import { UpdateLimitRuleDto } from './dto/update-limit-rule.dto';

@ApiTags('Admin Configuration')
@ApiBearerAuth('access-token')
@ApiUnauthorizedResponse({ description: 'Authentication required.' })
@ApiForbiddenResponse({ description: 'ADMIN role required.' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminConfigController {
  constructor(private readonly adminConfig: AdminConfigService) {}

  @Get('fee-rules')
  @ApiOperation({ summary: 'List all configured fee rules and tiers' })
  @ApiOkResponse({ description: 'Fee rules returned.' })
  listFeeRules() {
    return this.adminConfig.listFeeRules();
  }

  @Put('fee-rules/:serviceType')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update fee rule parameters for a service' })
  @ApiParam({ name: 'serviceType', enum: ServiceType })
  @ApiOkResponse({ description: 'Fee rule updated and audited.' })
  @ApiBadRequestResponse({ description: 'Invalid service key or rule values.' })
  @ApiNotFoundResponse({ description: 'Fee rule not found.' })
  updateFeeRule(
    @Param('serviceType', new ParseEnumPipe(ServiceType))
    serviceType: ServiceType,
    @Body() input: UpdateFeeRuleDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminConfig.updateFeeRule(serviceType, input, user.userId);
  }

  @Get('promotions')
  @ApiOperation({ summary: 'List all promotions' })
  @ApiOkResponse({ description: 'Promotions returned.' })
  listPromotions() {
    return this.adminConfig.listPromotions();
  }

  @Post('promotions')
  @ApiOperation({ summary: 'Create a fee promotion window' })
  @ApiCreatedResponse({ description: 'Promotion created and audited.' })
  @ApiBadRequestResponse({ description: 'Invalid promotion payload.' })
  createPromotion(
    @Body() input: CreatePromotionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminConfig.createPromotion(input, user.userId);
  }

  @Patch('promotions/:promotionId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update a promotion' })
  @ApiOkResponse({ description: 'Promotion updated and audited.' })
  @ApiBadRequestResponse({ description: 'Invalid promotion payload or ID.' })
  @ApiNotFoundResponse({ description: 'Promotion not found.' })
  updatePromotion(
    @Param('promotionId') promotionId: string,
    @Body() input: UpdatePromotionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminConfig.updatePromotion(promotionId, input, user.userId);
  }

  @Patch('promotions/:promotionId/deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Deactivate a promotion' })
  @ApiOkResponse({ description: 'Promotion deactivated and audited.' })
  @ApiBadRequestResponse({ description: 'Invalid promotion ID.' })
  @ApiNotFoundResponse({ description: 'Promotion not found.' })
  deactivatePromotion(
    @Param('promotionId') promotionId: string,
    @Body() input: DeactivatePromotionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminConfig.deactivatePromotion(
      promotionId,
      input,
      user.userId,
    );
  }

  @Get('limit-rules')
  @ApiOperation({ summary: 'List all limit rules by verification level' })
  @ApiOkResponse({ description: 'Limit rules returned.' })
  listLimitRules() {
    return this.adminConfig.listLimitRules();
  }

  @Patch('limit-rules/:verificationLevel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update daily or per-payment limits for a level' })
  @ApiParam({ name: 'verificationLevel', enum: VerificationLevel })
  @ApiOkResponse({ description: 'Limit rule updated and audited.' })
  @ApiBadRequestResponse({ description: 'Invalid level or limit bounds.' })
  @ApiNotFoundResponse({ description: 'Limit rule not found.' })
  updateLimitRule(
    @Param('verificationLevel', new ParseEnumPipe(VerificationLevel))
    verificationLevel: VerificationLevel,
    @Body() input: UpdateLimitRuleDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminConfig.updateLimitRule(
      verificationLevel,
      input,
      user.userId,
    );
  }
}
