/**
 * [01_dwg_render Stage2] 轻量级视角魔方与 2D/3D 导航 HUD 组件
 * 纯 SVG + CSS 3D 立方体实现（零额外第三方 3D HUD 依赖），供 DWG 2D/3D 视角与后续 3D 模型适配器复用。
 */
import React from 'react';
import { Box, Compass, Layers, RotateCcw, RotateCw } from 'lucide-react';
import type {
  DwgDimensionMode,
  DwgOrientationState,
  DwgProjectionMode,
  DwgViewPreset,
} from '../core/dwgViewOrientation';

export interface ViewCubeHudProps {
  orientation: DwgOrientationState;
  onChangeDimensionMode: (mode: DwgDimensionMode) => void;
  onChangeProjectionMode?: (mode: DwgProjectionMode) => void;
  onRotate2d?: (deltaDeg: number) => void;
  onResetPlanarRoll?: () => void;
  onSelectPreset: (preset: DwgViewPreset) => void;
  onToggleFlatten2d?: (flattened: boolean) => void;
  /** 仅在 DWG 场景允许从 2D 切换回 3D；纯 3D 模型可隐藏 2D 平面旋转专属控件 */
  allow2dMode?: boolean;
  className?: string;
}

const CUBE_SIZE = 54;
const HALF = CUBE_SIZE / 2;

const QUICK_PRESETS: Array<{ id: DwgViewPreset; label: string }> = [
  { id: 'top', label: '顶' },
  { id: 'front', label: '前' },
  { id: 'right', label: '右' },
  { id: 'iso-ne', label: '等轴' },
];

export const ViewCubeHud: React.FC<ViewCubeHudProps> = ({
  orientation,
  onChangeDimensionMode,
  onChangeProjectionMode,
  onRotate2d,
  onResetPlanarRoll,
  onSelectPreset,
  onToggleFlatten2d,
  allow2dMode = true,
  className = '',
}) => {
  const is3d = orientation.dimensionMode === '3d';
  const roundedRoll = Math.round(orientation.planarRollDeg);

  // 将 CAD Z-up (azimuth, polar) 映射到 CSS 3D 立方体朝向
  const cssRotateX = Math.max(-89, Math.min(89, 90 - orientation.polarDeg));
  const cssRotateY = -orientation.azimuthDeg;

  const faces: Array<{
    preset: DwgViewPreset;
    label: string;
    transform: string;
  }> = [
    { preset: 'front', label: '前', transform: `rotateY(0deg) translateZ(${HALF}px)` },
    { preset: 'back', label: '后', transform: `rotateY(180deg) translateZ(${HALF}px)` },
    { preset: 'right', label: '右', transform: `rotateY(90deg) translateZ(${HALF}px)` },
    { preset: 'left', label: '左', transform: `rotateY(-90deg) translateZ(${HALF}px)` },
    { preset: 'top', label: '顶', transform: `rotateX(90deg) translateZ(${HALF}px)` },
    { preset: 'bottom', label: '底', transform: `rotateX(-90deg) translateZ(${HALF}px)` },
  ];

  return (
    <aside
      aria-label="视角控制"
      data-testid="viewcube-hud"
      className={`pointer-events-auto select-none flex flex-col items-end gap-2 ${className}`}
    >
      {/* 1. 模式切换胶囊：2D / 3D 切换与投影切换 */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-[#1b1b1d]/90 backdrop-blur-md border border-white/10 shadow-xl text-xs">
        {allow2dMode && (
          <div className="flex items-center rounded-lg bg-black/30 p-0.5">
            <button
              type="button"
              data-testid="hud-mode-2d"
              onClick={() => onChangeDimensionMode('2d')}
              className={`px-2 py-1 rounded-md font-medium transition-colors ${
                !is3d ? 'bg-sky-500/25 text-sky-300' : 'text-slate-400 hover:text-white'
              }`}
              title="切换至二维俯视"
            >
              2D
            </button>
            <button
              type="button"
              data-testid="hud-mode-3d"
              onClick={() => onChangeDimensionMode('3d')}
              className={`px-2 py-1 rounded-md font-medium transition-colors ${
                is3d ? 'bg-sky-500/25 text-sky-300' : 'text-slate-400 hover:text-white'
              }`}
              title="切换至三维自由视角"
            >
              3D
            </button>
          </div>
        )}

        {is3d && onChangeProjectionMode && (
          <button
            type="button"
            data-testid="hud-projection-toggle"
            onClick={() =>
              onChangeProjectionMode(
                orientation.projectionMode === 'orthographic' ? 'perspective' : 'orthographic'
              )
            }
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors"
            title={
              orientation.projectionMode === 'orthographic' ? '切换为透视投影' : '切换为正交投影'
            }
          >
            <Box className="w-3.5 h-3.5 text-sky-400" />
            <span>{orientation.projectionMode === 'orthographic' ? '正交' : '透视'}</span>
          </button>
        )}

        {!is3d && orientation.hasNonZeroZ && onToggleFlatten2d && (
          <button
            type="button"
            data-testid="hud-flatten-toggle"
            onClick={() => onToggleFlatten2d(!orientation.isFlattened2dPreview)}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg transition-colors ${
              orientation.isFlattened2dPreview
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.08]'
            }`}
            title="在二维俯视下临时压平 Z 高程"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{orientation.isFlattened2dPreview ? '已压平' : '高程'}</span>
          </button>
        )}
      </div>

      {/* 2. 2D 平面旋转指北环 vs 3D ViewCube 魔方 */}
      {!is3d ? (
        <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-2xl bg-[#1b1b1d]/90 backdrop-blur-md border border-white/10 shadow-xl">
          <button
            type="button"
            data-testid="hud-rotate-ccw"
            onClick={() => onRotate2d?.(-90)}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors"
            title="逆时针旋转 90° (Q)"
            aria-label="逆时针旋转 90 度"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="hud-compass-reset"
            onClick={() => onResetPlanarRoll?.()}
            className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-white/[0.08] transition-colors"
            title="点击复位正北俯视 (0°)"
          >
            <Compass
              className="w-4 h-4 text-sky-400 transition-transform duration-150"
              style={{ transform: `rotate(${-roundedRoll}deg)` }}
            />
            <span className="font-mono text-[11px] text-slate-200 min-w-[34px] text-center">
              {roundedRoll}°
            </span>
          </button>

          <button
            type="button"
            data-testid="hud-rotate-cw"
            onClick={() => onRotate2d?.(90)}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors"
            title="顺时针旋转 90° (E)"
            aria-label="顺时针旋转 90 度"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 p-2.5 rounded-2xl bg-[#1b1b1d]/90 backdrop-blur-md border border-white/10 shadow-2xl">
          {/* CSS 3D 交互魔方 */}
          <div
            className="relative flex items-center justify-center"
            style={{
              width: CUBE_SIZE + 20,
              height: CUBE_SIZE + 20,
              perspective: 240,
            }}
          >
            <div
              className="relative transition-transform duration-75"
              style={{
                width: CUBE_SIZE,
                height: CUBE_SIZE,
                transformStyle: 'preserve-3d',
                transform: `rotateX(${cssRotateX}deg) rotateY(${cssRotateY}deg)`,
              }}
            >
              {faces.map((face) => (
                <button
                  key={face.preset}
                  type="button"
                  data-testid={`hud-face-${face.preset}`}
                  onClick={() => onSelectPreset(face.preset)}
                  className="absolute inset-0 flex items-center justify-center text-[11px] font-medium text-slate-200 bg-[#27272b]/90 hover:bg-sky-500/40 hover:text-white border border-white/15 transition-colors cursor-pointer"
                  style={{
                    transform: face.transform,
                    backfaceVisibility: 'visible',
                  }}
                  title={`切换至${face.label}视图`}
                >
                  {face.label}
                </button>
              ))}
            </div>
          </div>

          {/* 快捷视角芯片 */}
          <div className="grid grid-cols-4 gap-1 w-full">
            {QUICK_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                data-testid={`hud-preset-${p.id}`}
                onClick={() => onSelectPreset(p.id)}
                className="px-1.5 py-1 rounded-md text-[10px] text-slate-300 hover:text-white bg-white/[0.04] hover:bg-sky-500/25 border border-white/[0.06] transition-colors text-center"
              >
                {p.label}
              </button>
            ))}
          </div>

          {!orientation.has3dElevationInCache && (
            <p className="text-[10px] text-amber-300/90 max-w-[136px] text-center leading-tight">
              旧缓存不含高程，重新读取原图可恢复三维高度
            </p>
          )}
        </div>
      )}
    </aside>
  );
};
