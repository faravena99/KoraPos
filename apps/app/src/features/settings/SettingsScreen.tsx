import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { bffClient, formatCLP } from '../../shared/api/bffClient';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import { FONT_SCALE_PRESETS, ThemeMode } from '../../shared/theme/tokens';
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleText,
} from '../../shared/ui/AppleComponents';
import { useAuth } from '../auth/AuthContext';

interface UserRow {
  id: string;
  email: string;
  username: string;
  fullName: string;
  isActive: boolean;
  roles: Array<{ roleCode: string; roleName: string }>;
}

interface RoleRow {
  code: string;
  name: string;
  description: string;
  permissions: string[];
}

interface PlanOverview {
  tenant: {
    id: string;
    name: string;
    planCode: string;
    planName: string;
    planTagline: string;
    monthlyPriceClp: number;
    deploymentMode: string;
    status: string;
  };
  usage: {
    usersUsed: number;
    maxUsers: number;
    branchesUsed: number;
    maxBranches: number;
    registersUsed: number;
    maxRegisters: number;
  };
  availablePlans: Array<{
    code: 'LOCAL_PC' | 'BARRIO' | 'PRO' | 'CADENA';
    name: string;
    tagline: string;
    monthlyPriceClp: number;
    deploymentType: 'LOCAL_PC' | 'CLOUD_HYBRID';
    maxBranches: number;
    maxRegisters: number;
    maxUsers: number;
  }>;
}

export const SettingsScreen: React.FC = () => {
  const { colors, prefs, applyPreferences } = useAppleTheme();
  const { user, hasPermission } = useAuth();

  const [savingPrefs, setSavingPrefs] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // RBAC management state
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [newEmail, setNewEmail] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRoleCode, setNewRoleCode] = useState('CASHIER');
  const [creatingUser, setCreatingUser] = useState(false);

  const canReadUsers = hasPermission('users:read');
  const canManageUsers = hasPermission('users:manage');
  const canManageSettings = hasPermission('settings:manage');
  const canExportData = hasPermission('reports:read');
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [planOverview, setPlanOverview] = useState<PlanOverview | null>(null);
  const [updatingPlan, setUpdatingPlan] = useState<string | null>(null);

  const loadTenantPlan = async () => {
    try {
      const res = await bffClient.request<PlanOverview>('/tenants/current');
      setPlanOverview(res);
    } catch {
      // ignore if endpoint not ready
    }
  };

  useEffect(() => {
    loadTenantPlan();
  }, []);

  const handleSelectPlan = async (planCode: 'LOCAL_PC' | 'BARRIO' | 'PRO' | 'CADENA') => {
    setUpdatingPlan(planCode);
    setStatusMsg(null);
    try {
      const updated = await bffClient.request<PlanOverview>('/tenants/plan', {
        method: 'PUT',
        body: { planCode },
      });
      setPlanOverview(updated);
      setStatusMsg(`Plan actualizado a ${updated.tenant.planName} (${formatCLP(updated.tenant.monthlyPriceClp)}/mes).`);
    } catch (e) {
      setStatusMsg(`Error al cambiar plan: ${(e as Error).message}`);
    } finally {
      setUpdatingPlan(null);
    }
  };

  const handleExport = async (key: string, endpoint: string, fallbackFile: string, label: string) => {
    setExportingKey(key);
    setStatusMsg(null);
    try {
      await bffClient.downloadFile(endpoint, fallbackFile);
      setStatusMsg(`${label} descargado correctamente en tu equipo.`);
    } catch (e) {
      setStatusMsg(`Error al exportar ${label}: ${(e as Error).message}`);
    } finally {
      setExportingKey(null);
    }
  };

  const loadRbac = async () => {
    if (!canReadUsers) return;
    try {
      const [uRes, rRes] = await Promise.all([
        bffClient.request<{ items: UserRow[] }>('/rbac/users'),
        bffClient.request<{ roles: RoleRow[] }>('/rbac/roles'),
      ]);
      setUsers(uRes.items);
      setRoles(rRes.roles);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadRbac();
  }, [canReadUsers]);

  const persistPrefs = async (patch: Partial<typeof prefs>) => {
    applyPreferences(patch);
    setSavingPrefs(true);
    try {
      await bffClient.request('/settings/preferences', { method: 'PUT', body: patch });
      setStatusMsg('Preferencias guardadas en tu perfil.');
    } catch (e) {
      setStatusMsg(`Error: ${(e as Error).message}`);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleCreateUser = async () => {
    if (!newEmail || !newUsername || !newFullName || !newPassword) {
      setStatusMsg('Completa todos los campos para registrar el usuario.');
      return;
    }
    setCreatingUser(true);
    setStatusMsg(null);
    try {
      await bffClient.request('/rbac/users', {
        method: 'POST',
        body: {
          email: newEmail,
          username: newUsername,
          fullName: newFullName,
          password: newPassword,
          roleCode: newRoleCode,
        },
      });
      setNewEmail('');
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      setStatusMsg('Usuario creado correctamente con su rol RBAC.');
      await loadRbac();
    } catch (e) {
      setStatusMsg(`Error al crear usuario: ${(e as Error).message}`);
    } finally {
      setCreatingUser(false);
    }
  };

  const toggleUserStatus = async (target: UserRow) => {
    try {
      await bffClient.request(`/rbac/users/${target.id}/status`, {
        method: 'PATCH',
        body: { isActive: !target.isActive },
      });
      await loadRbac();
    } catch (e) {
      setStatusMsg((e as Error).message);
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={styles.container}>
      <AppleText size={26} weight="700">
        Configuración y RBAC
      </AppleText>
      <AppleText size={14} muted style={{ marginBottom: 16 }}>
        Personaliza la apariencia estilo Apple, accesibilidad tipográfica y perfiles de acceso.
      </AppleText>

      {statusMsg ? (
        <View style={[styles.banner, { backgroundColor: colors.accentSoft }]}>
          <AppleText size={14} weight="500" color={colors.accent}>
            {statusMsg}
          </AppleText>
        </View>
      ) : null}

      {/* Appearance & Dynamic Type */}
      <AppleCard style={{ gap: 18, marginBottom: 18 }}>
        <View style={styles.rowBetween}>
          <AppleText size={18} weight="600">
            Apariencia y Accesibilidad
          </AppleText>
          {savingPrefs ? <AppleBadge label="Guardando..." /> : <AppleBadge label="Sincronizado" tone="success" />}
        </View>

        <View style={{ gap: 8 }}>
          <AppleText size={13} weight="600" muted>
            Tema de Interfaz (Claro / Oscuro)
          </AppleText>
          <AppleSegmentedControl
            value={prefs.themeMode}
            onChange={(val) => persistPrefs({ themeMode: val as ThemeMode })}
            options={[
              { label: 'Claro', value: 'light' },
              { label: 'Oscuro', value: 'dark' },
              { label: 'Sistema', value: 'system' },
            ]}
          />
        </View>

        <View style={{ gap: 8 }}>
          <AppleText size={13} weight="600" muted>
            Tamaño de Letra (Dynamic Type): {Math.round(prefs.fontScale * 100)}%
          </AppleText>
          <AppleSegmentedControl
            value={String(prefs.fontScale)}
            onChange={(val) => persistPrefs({ fontScale: Number(val) })}
            options={FONT_SCALE_PRESETS.map((p) => ({ label: p.label, value: String(p.value) }))}
          />
        </View>

        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <AppleText size={15} weight="500">
              Alto Contraste
            </AppleText>
            <AppleText size={13} muted>
              Refuerza bordes y textos secundarios para mejor legibilidad en caja.
            </AppleText>
          </View>
          <Switch
            value={prefs.highContrast}
            onValueChange={(v) => persistPrefs({ highContrast: v })}
            trackColor={{ true: colors.accent }}
          />
        </View>

        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <AppleText size={15} weight="500">
              Sonido al Escanear
            </AppleText>
            <AppleText size={13} muted>
              Confirmación auditiva al leer códigos QR o de barras.
            </AppleText>
          </View>
          <Switch
            value={prefs.soundEffects}
            onValueChange={(v) => persistPrefs({ soundEffects: v })}
            trackColor={{ true: colors.accent }}
          />
        </View>

        <View style={{ gap: 8 }}>
          <AppleText size={13} weight="600" muted>
            Posición del Panel de Caja (Estación Desktop)
          </AppleText>
          <AppleSegmentedControl
            value={prefs.posDockSide}
            onChange={(val) => persistPrefs({ posDockSide: val as 'left' | 'right' })}
            options={[
              { label: 'Caja a la Izquierda', value: 'left' },
              { label: 'Caja a la Derecha', value: 'right' },
            ]}
          />
        </View>

        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <AppleText size={15} weight="500">
              Mostrar Stock en Vivo en Caja
            </AppleText>
            <AppleText size={13} muted>
              Muestra las unidades/kg disponibles en cada tecla PLU dentro de la caja.
            </AppleText>
          </View>
          <Switch
            value={prefs.showStockInPos}
            onValueChange={(v) => persistPrefs({ showStockInPos: v })}
            trackColor={{ true: colors.accent }}
          />
        </View>
      </AppleCard>

      {/* Tenant Plan, Quotas & Local PC vs Cloud Mode */}
      {planOverview ? (
        <AppleCard style={{ gap: 14, marginBottom: 18 }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <AppleText size={18} weight="600">
                Plan y Suscripción · {planOverview.tenant.name}
              </AppleText>
              <AppleText size={13} muted>
                {planOverview.tenant.planTagline}
              </AppleText>
            </View>
            <AppleBadge
              label={`${planOverview.tenant.planName} · ${formatCLP(planOverview.tenant.monthlyPriceClp)}/mes`}
              tone="accent"
            />
          </View>

          <View style={styles.wrapRow}>
            <AppleBadge
              label={`Modalidad: ${planOverview.tenant.deploymentMode === 'LOCAL_PC' ? 'Instalación Local PC (Offline)' : 'Nube Híbrida + Respaldo Local'}`}
              tone={planOverview.tenant.deploymentMode === 'LOCAL_PC' ? 'success' : 'neutral'}
            />
            <AppleBadge
              label={`Usuarios: ${planOverview.usage.usersUsed}/${planOverview.usage.maxUsers}`}
              tone="neutral"
            />
            <AppleBadge
              label={`Cajas: ${planOverview.usage.registersUsed}/${planOverview.usage.maxRegisters}`}
              tone="neutral"
            />
            <AppleBadge
              label={`Sucursales: ${planOverview.usage.branchesUsed}/${planOverview.usage.maxBranches}`}
              tone="neutral"
            />
          </View>

          {canManageSettings ? (
            <View style={{ gap: 8 }}>
              <AppleText size={12} weight="600" muted>
                Planes Kora POS para PyMEs y Almacenes (toca para cambiar):
              </AppleText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {planOverview.availablePlans.map((p) => {
                  const active = p.code === planOverview.tenant.planCode;
                  return (
                    <Pressable
                      key={p.code}
                      disabled={active || Boolean(updatingPlan)}
                      onPress={() => handleSelectPlan(p.code)}
                      style={{
                        flexGrow: 1,
                        minWidth: 190,
                        padding: 12,
                        borderRadius: 12,
                        borderWidth: active ? 2 : 1,
                        borderColor: active ? colors.accent : colors.border,
                        backgroundColor: active ? colors.accentSoft : colors.surfaceSecondary,
                        gap: 4,
                      }}
                    >
                      <View style={styles.rowBetween}>
                        <AppleText size={14} weight="700" color={active ? colors.accent : colors.textPrimary}>
                          {p.name}
                        </AppleText>
                        <AppleText size={13} weight="700" color={colors.success} tabular>
                          {formatCLP(p.monthlyPriceClp)}/m
                        </AppleText>
                      </View>
                      <AppleText size={11} muted>
                        Hasta {p.maxRegisters} caja(s) · {p.maxUsers} usuarios · {p.maxBranches} sucursal(es)
                      </AppleText>
                      <AppleText size={11} color={active ? colors.accent : colors.textSecondary}>
                        {active ? 'Plan Activo' : updatingPlan === p.code ? 'Actualizando...' : p.tagline}
                      </AppleText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </AppleCard>
      ) : null}

      {/* Data Ownership & Local Backups ("Tus Registros Son Tuyos") */}
      {canExportData ? (
        <AppleCard style={{ gap: 14, marginBottom: 18 }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <AppleText size={18} weight="600">
                Mis Registros y Respaldos
              </AppleText>
              <AppleText size={13} muted>
                Tus ventas, inventario y arqueos siempre te pertenecen. Descárgalos para tu contador o respaldo local en 1 clic.
              </AppleText>
            </View>
            <AppleBadge label="Tus datos son tuyos" tone="success" />
          </View>

          <View style={styles.wrapRow}>
            <AppleButton
              label="Ventas (Excel/CSV)"
              icon="receipt-outline"
              variant="secondary"
              size="sm"
              loading={exportingKey === 'sales'}
              onPress={() => handleExport('sales', '/exports/sales.csv', 'kora-ventas.csv', 'Historial de ventas')}
            />
            <AppleButton
              label="Inventario y Stock (CSV)"
              icon="cube-outline"
              variant="secondary"
              size="sm"
              loading={exportingKey === 'inventory'}
              onPress={() => handleExport('inventory', '/exports/inventory.csv', 'kora-inventario.csv', 'Inventario')}
            />
            <AppleButton
              label="Arqueos Z (CSV)"
              icon="calculator-outline"
              variant="secondary"
              size="sm"
              loading={exportingKey === 'sessions'}
              onPress={() => handleExport('sessions', '/exports/sessions.csv', 'kora-arqueos.csv', 'Arqueos de caja')}
            />
            <AppleButton
              label="Respaldo Completo (JSON)"
              icon="cloud-download-outline"
              variant="primary"
              size="sm"
              loading={exportingKey === 'backup'}
              onPress={() =>
                handleExport('backup', '/exports/backup.json', 'kora-respaldo-completo.json', 'Respaldo completo')
              }
            />
          </View>
        </AppleCard>
      ) : null}

      {/* Current User RBAC Profile */}
      <AppleCard style={{ gap: 10, marginBottom: 18 }}>
        <AppleText size={18} weight="600">
          Tu Perfil Activo
        </AppleText>
        <AppleText size={15} weight="500">
          {user?.fullName} ({user?.email})
        </AppleText>
        <View style={styles.wrapRow}>
          {user?.roles.map((r) => (
            <AppleBadge key={r} label={r} tone="accent" />
          ))}
        </View>
        <AppleText size={13} muted>
          Permisos activos: {user?.permissions.length ?? 0} permisos granulares asignados desde el BFF.
        </AppleText>
      </AppleCard>

      {/* User Registration & RBAC Management */}
      {canManageUsers ? (
        <AppleCard style={{ gap: 14, marginBottom: 18 }}>
          <AppleText size={18} weight="600">
            Registrar Nuevo Usuario en Plataforma
          </AppleText>
          <View style={styles.gridTwo}>
            <View style={{ flex: 1, minWidth: 200 }}>
              <AppleInput label="Nombre Completo" value={newFullName} onChangeText={setNewFullName} placeholder="Ana Pérez" />
            </View>
            <View style={{ flex: 1, minWidth: 200 }}>
              <AppleInput label="Usuario" value={newUsername} onChangeText={setNewUsername} autoCapitalize="none" placeholder="aperez" />
            </View>
          </View>
          <View style={styles.gridTwo}>
            <View style={{ flex: 1, minWidth: 200 }}>
              <AppleInput label="Correo" value={newEmail} onChangeText={setNewEmail} autoCapitalize="none" placeholder="ana@bazar.cl" />
            </View>
            <View style={{ flex: 1, minWidth: 200 }}>
              <AppleInput label="Contraseña (mín. 8)" value={newPassword} onChangeText={setNewPassword} secureTextEntry placeholder="••••••••" />
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <AppleText size={13} weight="600" muted>
              Rol Asignado (RBAC)
            </AppleText>
            <AppleSegmentedControl
              value={newRoleCode}
              onChange={setNewRoleCode}
              options={[
                { label: 'Cajero', value: 'CASHIER' },
                { label: 'Bodeguero', value: 'WAREHOUSE_OPERATOR' },
                { label: 'Supervisor', value: 'SUPERVISOR' },
                { label: 'Admin', value: 'BRANCH_MANAGER' },
              ]}
            />
          </View>

          <AppleButton label="Crear Usuario" onPress={handleCreateUser} loading={creatingUser} />
        </AppleCard>
      ) : null}

      {canReadUsers ? (
        <AppleCard style={{ gap: 12, marginBottom: 18 }}>
          <AppleText size={18} weight="600">
            Usuarios Registrados ({users.length})
          </AppleText>
          {users.map((u) => (
            <View
              key={u.id}
              style={[styles.userItem, { borderBottomColor: colors.border }]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <AppleText size={15} weight="600">
                  {u.fullName}
                </AppleText>
                <AppleText size={13} muted>
                  {u.username} · {u.email}
                </AppleText>
                <View style={styles.wrapRow}>
                  {u.roles.map((r) => (
                    <AppleBadge key={r.roleCode} label={r.roleName} />
                  ))}
                  <AppleBadge label={u.isActive ? 'Activo' : 'Inactivo'} tone={u.isActive ? 'success' : 'danger'} />
                </View>
              </View>
              {canManageUsers && u.id !== user?.id ? (
                <AppleButton
                  label={u.isActive ? 'Desactivar' : 'Activar'}
                  variant={u.isActive ? 'secondary' : 'success'}
                  onPress={() => toggleUserStatus(u)}
                />
              ) : null}
            </View>
          ))}
        </AppleCard>
      ) : null}

      {roles.length > 0 ? (
        <AppleCard style={{ gap: 10 }}>
          <AppleText size={18} weight="600">
            Matriz de Roles RBAC
          </AppleText>
          {roles.map((r) => (
            <View key={r.code} style={[styles.userItem, { borderBottomColor: colors.border, flexDirection: 'column', alignItems: 'flex-start' }]}>
              <AppleText size={15} weight="600">
                {r.name} ({r.code})
              </AppleText>
              <AppleText size={13} muted>
                {r.description}
              </AppleText>
              <AppleText size={12} muted style={{ marginTop: 4 }}>
                Permisos: {r.permissions.join(', ')}
              </AppleText>
            </View>
          ))}
        </AppleCard>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { padding: 20, maxWidth: 1040, width: '100%', alignSelf: 'center', paddingBottom: 48 },
  banner: { padding: 12, borderRadius: 12, marginBottom: 16 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  gridTwo: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  userItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
