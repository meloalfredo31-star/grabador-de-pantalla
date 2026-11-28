import { useCallback, useEffect, useState } from 'react';
import type { MediaDeviceOption } from '../types/studio';

export function useMediaDevices() {
  const [cameras, setCameras] = useState<MediaDeviceOption[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceOption[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceOption[]>([]);
  const [hasPermissionLabels, setHasPermissionLabels] = useState(false);

  const enumerate = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoIns: MediaDeviceOption[] = [];
      const audioIns: MediaDeviceOption[] = [];
      const audioOuts: MediaDeviceOption[] = [];
      let foundLabel = false;

      devices.forEach((d, idx) => {
        if (d.label) foundLabel = true;
        if (d.kind === 'videoinput') {
          videoIns.push({
            deviceId: d.deviceId,
            label: d.label || `Cámara ${videoIns.length + 1}`,
            kind: d.kind,
          });
        } else if (d.kind === 'audioinput') {
          audioIns.push({
            deviceId: d.deviceId,
            label: d.label || `Micrófono ${audioIns.length + 1}`,
            kind: d.kind,
          });
        } else if (d.kind === 'audiooutput') {
          audioOuts.push({
            deviceId: d.deviceId,
            label: d.label || `Salida de audio ${idx + 1}`,
            kind: d.kind,
          });
        }
      });

      setCameras(videoIns);
      setMicrophones(audioIns);
      setSpeakers(audioOuts);
      setHasPermissionLabels(foundLabel);
    } catch (err) {
      console.warn('Error enumerating media devices:', err);
    }
  }, []);

  useEffect(() => {
    enumerate();
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    md.addEventListener('devicechange', enumerate);
    return () => md.removeEventListener('devicechange', enumerate);
  }, [enumerate]);

  return {
    cameras,
    microphones,
    speakers,
    hasPermissionLabels,
    refreshDevices: enumerate,
  };
}
