import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { UpdatePreferencesDto } from './settings.dto';

@Injectable()
export class SettingsService {
  constructor(private readonly db: DatabaseService) {}

  async getPreferences(userId: string) {
    const res = await this.db.query(
      `SELECT theme_mode AS "themeMode", font_scale::float AS "fontScale",
              high_contrast AS "highContrast", sound_effects AS "soundEffects",
              pos_dock_side AS "posDockSide", show_stock_in_pos AS "showStockInPos", locale
       FROM user_preferences WHERE user_id = $1`,
      [userId],
    );
    return (
      res.rows[0] ?? {
        themeMode: 'system',
        fontScale: 1.0,
        highContrast: false,
        soundEffects: true,
        posDockSide: 'right',
        showStockInPos: true,
        locale: 'es-CL',
      }
    );
  }

  async updatePreferences(userId: string, dto: UpdatePreferencesDto) {
    const current = await this.getPreferences(userId);
    const next = {
      themeMode: dto.themeMode ?? current.themeMode,
      fontScale: dto.fontScale ?? current.fontScale,
      highContrast: dto.highContrast ?? current.highContrast,
      soundEffects: dto.soundEffects ?? current.soundEffects,
      posDockSide: dto.posDockSide ?? current.posDockSide,
      showStockInPos: dto.showStockInPos ?? current.showStockInPos,
      locale: dto.locale ?? current.locale,
    };

    await this.db.query(
      `INSERT INTO user_preferences (user_id, theme_mode, font_scale, high_contrast, sound_effects, pos_dock_side, show_stock_in_pos, locale)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id) DO UPDATE SET
         theme_mode = EXCLUDED.theme_mode,
         font_scale = EXCLUDED.font_scale,
         high_contrast = EXCLUDED.high_contrast,
         sound_effects = EXCLUDED.sound_effects,
         pos_dock_side = EXCLUDED.pos_dock_side,
         show_stock_in_pos = EXCLUDED.show_stock_in_pos,
         locale = EXCLUDED.locale`,
      [
        userId,
        next.themeMode,
        next.fontScale,
        next.highContrast,
        next.soundEffects,
        next.posDockSide,
        next.showStockInPos,
        next.locale,
      ],
    );

    return next;
  }
}
