import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateTenantPlanDto {
  @IsIn(['LOCAL_PC', 'BARRIO', 'PRO', 'CADENA'])
  planCode: 'LOCAL_PC' | 'BARRIO' | 'PRO' | 'CADENA';

  @IsIn(['LOCAL_PC', 'CLOUD_HYBRID'])
  @IsOptional()
  deploymentMode?: 'LOCAL_PC' | 'CLOUD_HYBRID';

  @IsString()
  @IsOptional()
  @MaxLength(140)
  businessName?: string;
}
