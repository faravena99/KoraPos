import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import { AppleButton, AppleCard, AppleInput, AppleText } from '../../shared/ui/AppleComponents';

const SAMPLE_BARCODES = [
  { label: 'Agua 1.5L (EAN-13)', code: '7801610001011' },
  { label: 'Cola 350ml (EAN-13)', code: '7801610001028' },
  { label: 'Pan 450g (Balanza GS1)', code: '2000101004507' },
  { label: 'Palta Hass (PLU)', code: '102' },
];

export const QrBarcodeScannerModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onScanned: (code: string) => void;
}> = ({ visible, onClose, onScanned }) => {
  const { colors } = useAppleTheme();
  const [manualCode, setManualCode] = useState('');

  const handleEmit = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    setManualCode('');
    onScanned(clean);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <AppleCard style={styles.modalCard}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="barcode-outline" size={22} color={colors.accent} />
              <AppleText size={19} weight="700">
                Lector de Código de Barras
              </AppleText>
            </View>
            <Pressable onPress={onClose}>
              <AppleText size={15} weight="600" color={colors.accent}>
                Cerrar
              </AppleText>
            </Pressable>
          </View>

          <AppleText size={13} muted>
            {Platform.OS === 'web'
              ? 'Usa tu pistola láser USB/Bluetooth (EAN-13, UPC, balanza GS1 o PLU corto) o ingresa el código manualmente.'
              : 'Apunta la cámara al código de barras del envase (EAN-13 / UPC / etiqueta de balanza).'}
          </AppleText>

          <NativeCameraViewWrapper onScanned={handleEmit} />

          <View style={{ gap: 10, marginTop: 6 }}>
            <AppleInput
              label="Código de Barras (EAN-13 / Balanza GS1 / PLU)"
              icon="barcode-outline"
              value={manualCode}
              onChangeText={setManualCode}
              placeholder="Ej: 7801610001011 o 2000101004507"
              autoFocus
              onSubmitEditing={() => handleEmit(manualCode)}
            />
            <AppleButton label="Confirmar Código" icon="checkmark" onPress={() => handleEmit(manualCode)} />
          </View>

          <View style={{ gap: 8, marginTop: 10 }}>
            <AppleText size={12} weight="600" muted>
              Códigos de barras de prueba rápida (incluye etiqueta de balanza):
            </AppleText>
            <View style={styles.sampleWrap}>
              {SAMPLE_BARCODES.map((s) => (
                <Pressable
                  key={s.code}
                  onPress={() => handleEmit(s.code)}
                  style={[styles.sampleBtn, { backgroundColor: colors.surfaceSecondary }]}
                >
                  <AppleText size={12} weight="600">
                    {s.label}
                  </AppleText>
                  <AppleText size={11} muted tabular>
                    {s.code}
                  </AppleText>
                </Pressable>
              ))}
            </View>
          </View>
        </AppleCard>
      </View>
    </Modal>
  );
};

const NativeCameraViewWrapper: React.FC<{ onScanned: (code: string) => void }> = ({ onScanned }) => {
  const { colors } = useAppleTheme();
  const [locked, setLocked] = useState(false);

  if (Platform.OS === 'web') {
    return (
      <View style={[styles.webCameraBox, { backgroundColor: colors.surfaceSecondary }]}>
        <Ionicons name="scan-outline" size={26} color={colors.accent} />
        <AppleText size={14} weight="600">
          Modo Pistola Láser USB / Bluetooth Activo
        </AppleText>
        <AppleText size={12} muted style={{ textAlign: 'center' }}>
          Escanea directamente el código de barras de fábrica del producto o una etiqueta de balanza (prefijo 20). En iOS y Android se activa la cámara nativa.
        </AppleText>
      </View>
    );
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { CameraView, useCameraPermissions } = require('expo-camera');
    const [permission, requestPermission] = useCameraPermissions();

    if (!permission?.granted) {
      return (
        <View style={[styles.webCameraBox, { backgroundColor: colors.surfaceSecondary }]}>
          <AppleText size={13} muted>
            Se requiere permiso de cámara para leer códigos de barras.
          </AppleText>
          <AppleButton label="Permitir Cámara" onPress={requestPermission} />
        </View>
      );
    }

    return (
      <View style={styles.cameraFrame}>
        <CameraView
          style={{ flex: 1 }}
          barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'] }}
          onBarcodeScanned={({ data }: { data: string }) => {
            if (locked || !data) return;
            setLocked(true);
            onScanned(data);
            setTimeout(() => setLocked(false), 1200);
          }}
        />
      </View>
    );
  } catch {
    return null;
  }
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,10,14,0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: { width: '100%', maxWidth: 490, gap: 12, padding: 22, borderRadius: 22 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  webCameraBox: {
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    gap: 6,
  },
  cameraFrame: { height: 220, borderRadius: 14, overflow: 'hidden' },
  sampleWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sampleBtn: {
    width: '48%',
    flexGrow: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 2,
  },
});
