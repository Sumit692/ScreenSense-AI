import { Check, Crop, Loader2, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../services/api';
import type { CaptureRegion } from '../types';

interface RegionSelectorModalProps {
  open: boolean;
  monitorIndex: number;
  initialRegion: CaptureRegion | null;
  onClose: () => void;
  onApply: (region: CaptureRegion | null) => void;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function RegionSelectorModal({
  open,
  monitorIndex,
  initialRegion,
  onClose,
  onApply,
}: RegionSelectorModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [dims, setDims] = useState({ origW: 1920, origH: 1080 });
  const [box, setBox] = useState<Box | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const loadSnapshot = async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await api.fetchMonitorSnapshot(monitorIndex);
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return snap.blobUrl;
      });
      setDims({ origW: snap.originalWidth, origH: snap.originalHeight });
      if (initialRegion && snap.originalWidth > 0 && snap.originalHeight > 0) {
        setBox({
          x: initialRegion.x / snap.originalWidth,
          y: initialRegion.y / snap.originalHeight,
          w: initialRegion.width / snap.originalWidth,
          h: initialRegion.height / snap.originalHeight,
        });
      } else {
        setBox(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to capture monitor snapshot.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    loadSnapshot();
    return () => {
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [open, monitorIndex]);

  if (!open) return null;

  const getRelativePoint = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelativePoint(e);
    dragStart.current = pt;
    setBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    const pt = getRelativePoint(e);
    const start = dragStart.current;
    setBox({
      x: Math.min(start.x, pt.x),
      y: Math.min(start.y, pt.y),
      w: Math.abs(pt.x - start.x),
      h: Math.abs(pt.y - start.y),
    });
  };

  const handlePointerUp = () => {
    dragStart.current = null;
  };

  const pixelRegion: CaptureRegion | null =
    box && box.w * dims.origW >= 20 && box.h * dims.origH >= 20
      ? {
          x: Math.round(box.x * dims.origW),
          y: Math.round(box.y * dims.origH),
          width: Math.round(box.w * dims.origW),
          height: Math.round(box.h * dims.origH),
        }
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="app-surface w-full max-w-4xl rounded-3xl p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crop className="h-5 w-5 text-blue-400" />
            <div>
              <h3 className="text-base font-semibold">Select Screen Region (Display {monitorIndex})</h3>
              <p className="text-xs app-text-muted">Drag across the snapshot to limit capture to one area</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadSnapshot}
              className="rounded-lg border app-border p-1.5 app-text-secondary hover:text-blue-400 cursor-pointer"
              title="Refresh snapshot"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border app-border p-1.5 app-text-secondary hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div className="relative overflow-hidden rounded-2xl border app-border bg-black">
          {loading ? (
            <div className="flex h-72 items-center justify-center gap-2 text-sm app-text-secondary">
              <Loader2 className="h-5 w-5 animate-spin text-blue-400" />
              Capturing snapshot...
            </div>
          ) : blobUrl ? (
            <div
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="relative select-none cursor-crosshair touch-none"
            >
              <img
                src={blobUrl}
                alt="Monitor snapshot for region selection"
                className="block max-h-[60vh] w-full object-contain pointer-events-none"
                draggable={false}
              />
              {box && box.w > 0 && box.h > 0 && (
                <div
                  className="pointer-events-none absolute border-2 border-blue-400 bg-blue-500/20 shadow-[0_0_0_9999px_rgba(2,6,23,0.52)]"
                  style={{
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.w * 100}%`,
                    height: `${box.h * 100}%`,
                  }}
                />
              )}
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-mono app-text-secondary">
            {pixelRegion
              ? `Selected: ${pixelRegion.width} × ${pixelRegion.height} px at (${pixelRegion.x}, ${pixelRegion.y})`
              : `Full monitor: ${dims.origW} × ${dims.origH} px`}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onApply(null);
                onClose();
              }}
              className="rounded-xl border app-border px-3.5 py-2 text-xs font-medium app-text-secondary hover:border-blue-500/40 cursor-pointer"
            >
              Use Full Monitor
            </button>
            <button
              type="button"
              disabled={!pixelRegion}
              onClick={() => {
                if (pixelRegion) {
                  onApply(pixelRegion);
                  onClose();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              Apply Region
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
