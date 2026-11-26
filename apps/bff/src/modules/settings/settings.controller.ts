import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { CurrentUser } from '../../shared/infrastructure/security/current-user.decorator';
import { JwtAuthGuard } from '../../shared/infrastructure/security/jwt.guard';
import { UpdatePreferencesDto } from './settings.dto';
import { SettingsService } from './settings.service';

@Controller('settings')
@UseGuards(JwtAuthGuard)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('preferences')
  async getPreferences(@CurrentUser() user: AuthenticatedUser) {
    return { preferences: await this.settingsService.getPreferences(user.sub) };
  }

  @Put('preferences')
  async updatePreferences(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdatePreferencesDto) {
    return { preferences: await this.settingsService.updatePreferences(user.sub, dto) };
  }
}
