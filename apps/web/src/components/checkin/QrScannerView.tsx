import { useEffect, useRef, useState } from 'react';
import { CameraOff, Keyboard } from 'lucide-react';
import { Button } from '../ui/Button';

interface QrScannerViewProps {
  onScan: (payload: string) => void;
  onManualFallback: () => void;
}

export function QrScannerView({ onScan, onManualFallback }: QrScannerViewProps) {
  const containerId = 'qr-reader-region';
  const lastScanRef = useRef<{ text: string; ts: number } | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let stopScanner: (() => Promise<void>) | null = null;

    async function start() {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (!active) return;

        const scanner = new Html5Qrcode(containerId);
        stopScanner = async () => {
          try {
            if (scanner.isScanning) {
              await scanner.stop();
            }
            scanner.clear();
          } catch {
            // Ignore cleanup errors
          }
        };

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          (decodedText) => {
            const now = Date.now();
            if (
              lastScanRef.current &&
              lastScanRef.current.text === decodedText &&
              now - lastScanRef.current.ts < 2000
            ) {
              return;
            }
            lastScanRef.current = { text: decodedText, ts: now };
            onScan(decodedText);
          },
          () => {
            // Ignore per-frame decode misses
          }
        );
      } catch {
        if (active) {
          setCameraError(
            'Camera access was denied or no camera is available. You can enter the ticket or phone manually.'
          );
        }
      }
    }

    start();

    return () => {
      active = false;
      void stopScanner?.();
    };
  }, [onScan]);

  return (
    <div className="space-y-4">
      {cameraError ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-6 text-center">
          <CameraOff className="mb-3 h-8 w-8 text-[var(--status-rejected-fg)]" aria-hidden="true" />
          <p className="text-sm text-[var(--text-muted)]">{cameraError}</p>
          <Button className="mt-4" onClick={onManualFallback}>
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            Enter Manually
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border-2 border-[var(--sport-accent)] bg-black">
          <div id={containerId} className="w-full" />
        </div>
      )}
    </div>
  );
}
