import React, { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useAppleTheme } from '../../shared/theme/ThemeProvider';
import { AppleButton, AppleCard, AppleInput, AppleText } from '../../shared/ui/AppleComponents';

const SAMPLE_CODES = [
  { label: 'Agua 1.5L (QR)', code: 'QR-BEB-001' },
  { label: 'Cola 350ml (EAN)', code: '7801610001028' },
  { label: 'Leche 1L (QR)', code: 'QR-LAC-001' },
  { label: 'Detergente 3L (QR)', code: 'QR-LIM-001' },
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
            <AppleText size={19} weight="700">
              Escáner QR y Código de Barras
            </AppleText>
            <Pressable onPress={onClose}>
              <AppleText size={15} weight="600" color={colors.accent}>
                Cerrar
              </AppleText>
            </Pressable>
          </View>

          <AppleText size={13} muted>
            {Platform.OS === 'web'
              ? 'Escanea con lector USB/Bluetooth o ingresa un código QR/EAN-13 manualmente.'
              : 'Apunta la cámara al código QR o código de barras del producto.'}
          </AppleText>

          <NativeCameraViewWrapper onScanned={handleEmit} />

          <View style={{ gap: 10, marginTop: 8 }}>
            <AppleInput
              label="Lectura directa (USB HID o Manual)"
              value={manualCode}
              onChangeText={setManualCode}
              placeholder="Ej: QR-BEB-001 o 7801610001011"
              autoFocus
              onSubmitEditing={() => handleEmit(manualCode)}
            />
            <AppleButton label="Confirmar Código" onPress={() => handleEmit(manualCode)} />
          </View>

          <View style={{ gap: 8, marginTop: 12 }}>
            <AppleText size={12} weight="600" muted>
              Códigos QR/EAN de prueba rápida:
            </AppleText>
            <View style={styles.sampleWrap}>
              {SAMPLE_CODES.map((s) => (
                <Pressable
                  key={s.code}
                  onPress={() => handleEmit(s.code)}
                  style={[styles.sampleBtn, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
                >
                  <AppleText size={12} weight="600">
                    {s.label}
                  </AppleText>
                  <AppleText size={11} muted>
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
      <View style={[styles.webCameraBox, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
        <AppleText size={14} weight="600">
          Modo Caja Web Activo
        </AppleText>
        <AppleText size={12} muted style={{ textAlign: 'center' }}>
          Conecta un lector USB/Bluetooth o usa los códigos de prueba abajo. En iOS y Android se activa la cámara nativa automáticamente.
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
        <View style={[styles.webCameraBox, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
          <AppleText size={13} muted>
            Se requiere permiso de cámara para escanear QR.
          </AppleText>
          <AppleButton label="Permitir Cámara" onPress={requestPermission} />
        </View>
      );
    }

    return (
      <View style={styles.cameraFrame}>
        <CameraView
          style={{ flex: 1 }}
          barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'upc_a', 'code128'] }}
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
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: { width: '100%', maxWidth: 480, gap: 12 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  webCameraBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 18,
    alignItems: 'center',
    gap: 8,
  },
  cameraFrame: { height: 220, borderRadius: 14, overflow: 'hidden' },
  sampleWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sampleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
