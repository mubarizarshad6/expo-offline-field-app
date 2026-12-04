import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, Platform } from 'react-native';

import { useServices } from '@/services/ServicesProvider';

/** Camera first on a phone, photo library on web or when the camera is refused. */
export function usePhotoCapture(jobId: string) {
  const services = useServices();
  const [busy, setBusy] = useState(false);

  const save = async (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled) return;
    setBusy(true);
    try {
      for (const asset of result.assets) await services.addPhoto(jobId, asset.uri, { width: asset.width, height: asset.height });
    } finally {
      setBusy(false);
    }
  };

  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, exif: false };

  const fromLibrary = async () => save(await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true }));

  const fromCamera = async () => {
    if (Platform.OS === 'web') return fromLibrary();
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Camera access is off', 'Allow camera access in Settings to take photos, or choose photos from your library.');
      return fromLibrary();
    }
    return save(await ImagePicker.launchCameraAsync(options));
  };

  return { busy, fromCamera, fromLibrary };
}
