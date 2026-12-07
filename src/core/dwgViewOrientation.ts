/**
 * [01_dwg_render Stage2] DWG 2D 平面旋转与可选 3D CAD Z-up 视角旋转控制器
 * 1. 纯数学与状态辅助函数保持零 DOM 依赖，支持 Node 单测直接覆盖；
 * 2. 控制器通过操作 Three.js 相机、OrbitControls._quat 与动态安全裁剪面，
 *    在不破坏 @mlightcad 既有 2D 平移/框选/CGCS2000 居中基础上扩展 2D 平面旋转与 3D 自由轨道视角。
 */
import * as THREE from 'three';

export type DwgDimensionMode = '2d' | '3d';
export type DwgProjectionMode = 'orthographic' | 'perspective';
export type DwgInteractiveTool = 'pan' | 'select' | 'orbit';
export type DwgViewPreset =
  | 'top'
  | 'bottom'
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'iso-ne'
  | 'iso-nw'
  | 'iso-se'
  | 'iso-sw';

export interface DwgBounds3D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface DwgSafeClipResult {
  span: number;
  orbitDist: number;
  near: number;
  far: number;
}

export interface DwgOrientationState {
  dimensionMode: DwgDimensionMode;
  projectionMode: DwgProjectionMode;
  interactiveTool: DwgInteractiveTool;
  planarRollDeg: number;
  azimuthDeg: number;
  polarDeg: number;
  hasNonZeroZ: boolean;
  isFlattened2dPreview: boolean;
  has3dElevationInCache: boolean;
}

export interface DwgVector3Like {
  x: number;
  y: number;
  z: number;
}

export interface DwgPresetCameraBasis {
  direction: DwgVector3Like;
  up: DwgVector3Like;
  azimuthDeg: number;
  polarDeg: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const PERSPECTIVE_FOV_DEG = 45;
const PERSPECTIVE_TAN_HALF_FOV = Math.tan((PERSPECTIVE_FOV_DEG * 0.5) * DEG_TO_RAD);

/**
 * 将角度归一化至 [-180, 180) 区间。
 */
export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
  if (Object.is(wrapped, -0) || Math.abs(wrapped) < 1e-6) wrapped = 0;
  return wrapped;
}

/**
 * 计算 2D 平面旋转角对应的相机 Up 向量（(-sin θ, cos θ, 0)）。
 */
export function compute2dCameraUpVector(planarRollDeg: number): DwgVector3Like {
  const rad = normalizeAngleDeg(planarRollDeg) * DEG_TO_RAD;
  const x = -Math.sin(rad);
  const y = Math.cos(rad);
  return {
    x: Math.abs(x) < 1e-7 ? 0 : x,
    y: Math.abs(y) < 1e-7 ? 0 : y,
    z: 0,
  };
}

/**
 * [01_dwg_render Stage2] 根据二维聚簇包围盒 + Z 轴高程范围动态计算安全近远裁剪面，
 * 彻底解决高 Z 测绘等高线（如 500m~3000m）及 CGCS2000 大坐标在 2D/3D 倾斜状态下被裁剪的问题。
 */
export function computeSafeClippingPlanes(params: {
  width: number;
  height: number;
  minZ?: number;
  maxZ?: number;
  cameraDistance?: number;
  projectionMode: DwgProjectionMode;
}): DwgSafeClipResult {
  const w = Number.isFinite(params.width) ? Math.abs(params.width) : 0;
  const h = Number.isFinite(params.height) ? Math.abs(params.height) : 0;
  const minZ = Number.isFinite(params.minZ) ? (params.minZ as number) : 0;
  const maxZ = Number.isFinite(params.maxZ) ? (params.maxZ as number) : 0;
  const zSpan = Math.abs(maxZ - minZ);

  const span = Math.max(w, h, zSpan, 100);
  const orbitDist = Math.max(span * 2.5, 500);

  if (params.projectionMode === 'orthographic') {
    return {
      span,
      orbitDist,
      near: -orbitDist * 10,
      far: orbitDist * 20,
    };
  }

  const dist = Math.max(
    Number.isFinite(params.cameraDistance) ? Math.abs(params.cameraDistance as number) : orbitDist,
    1
  );
  return {
    span,
    orbitDist,
    near: Math.max(dist * 1e-3, 0.05),
    far: Math.max(dist * 200, span * 50),
  };
}

/**
 * 计算 CAD Z-up 坐标系下各标准六视图与等轴测预设的单位视线偏移向量与 Up 轴。
 */
export function getPresetCameraBasis(preset: DwgViewPreset): DwgPresetCameraBasis {
  const invSqrt3 = 1 / Math.sqrt(3);
  switch (preset) {
    case 'top':
      return {
        direction: { x: 0, y: 0, z: 1 },
        up: { x: 0, y: 1, z: 0 },
        azimuthDeg: 0,
        polarDeg: 0,
      };
    case 'bottom':
      return {
        direction: { x: 0, y: 0, z: -1 },
        up: { x: 0, y: -1, z: 0 },
        azimuthDeg: 0,
        polarDeg: 180,
      };
    case 'front':
      return {
        direction: { x: 0, y: -1, z: 0 },
        up: { x: 0, y: 0, z: 1 },
        azimuthDeg: 0,
        polarDeg: 90,
      };
    case 'back':
      return {
        direction: { x: 0, y: 1, z: 0 },
        up: { x: 0, y: 0, z: 1 },
        azimuthDeg: 180,
        polarDeg: 90,
      };
    case 'left':
      return {
        direction: { x: -1, y: 0, z: 0 },
        up: { x: 0, y: 0, z: 1 },
        azimuthDeg: -90,
        polarDeg: 90,
      };
    case 'right':
      return {
        direction: { x: 1, y: 0, z: 0 },
        up: { x: 0, y: 0, z: 1 },
        azimuthDeg: 90,
        polarDeg: 90,
      };
    case 'iso-nw':
      return {
        direction: { x: -invSqrt3, y: -invSqrt3, z: invSqrt3 },
        up: { x: 0, y: 0, z: 1 },
        azimuthDeg: -45,
        polarDeg: 54.74,
      };
    case 'iso-se':
      return {
        direction: { x: invSqrt3, y: invSqrt3, z: invSqrt3 },
        up: { x: 0, y: 0, z: 1 },
        azimuthDeg: 135,
        polarDeg: 54.74,
      };
    case 'iso-sw':
      return {
        direction: { x: -invSqrt3, y: invSqrt3, z: invSqrt3 },
        up: { x: 0, y: 0, z: 1 },
        azimuthDeg: -135,
        polarDeg: 54.74,
      };
    case 'iso-ne':
    default:
      return {
        direction: { x: invSqrt3, y: -invSqrt3, z: invSqrt3 },
        up: { x: 0, y: 0, z: 1 },
        azimuthDeg: 45,
        polarDeg: 54.74,
      };
  }
}

/**
 * 从相对目标点的三维偏移向量反推 CAD Z-up 球坐标方位角（正东/前基准）与俯仰角。
 */
export function computeOrbitAnglesFromOffset(
  dx: number,
  dy: number,
  dz: number
): { azimuthDeg: number; polarDeg: number } {
  const len = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(len) || len < 1e-8) {
    return { azimuthDeg: 0, polarDeg: 0 };
  }
  const clampedCos = Math.max(-1, Math.min(1, dz / len));
  const polarDeg = Math.acos(clampedCos) * RAD_TO_DEG;
  const xyLen = Math.hypot(dx, dy);
  if (xyLen < 1e-6) {
    return { azimuthDeg: 0, polarDeg: Math.round(polarDeg * 100) / 100 };
  }
  // 约定：正前 (0, -1, 0) 为 azimuth=0°，右侧 (+1, 0, 0) 为 +90°
  const azimuthDeg = normalizeAngleDeg(Math.atan2(dx, -dy) * RAD_TO_DEG);
  return {
    azimuthDeg: Math.round(azimuthDeg * 100) / 100,
    polarDeg: Math.round(polarDeg * 100) / 100,
  };
}

export function createInitialOrientationState(): DwgOrientationState {
  return {
    dimensionMode: '2d',
    projectionMode: 'orthographic',
    interactiveTool: 'pan',
    planarRollDeg: 0,
    azimuthDeg: 0,
    polarDeg: 0,
    hasNonZeroZ: false,
    isFlattened2dPreview: false,
    has3dElevationInCache: true,
  };
}

/**
 * [01_dwg_render Stage2] 运行时 DWG 视角控制器：
 * 管理 2D 平面旋转、3D Z-up 轨道旋转、正交/透视双相机切换与平滑预设动画。
 */
export class DwgViewOrientationController {
  private state: DwgOrientationState = createInitialOrientationState();
  private bounds: DwgBounds3D = {
    minX: -500,
    maxX: 500,
    minY: -500,
    maxY: 500,
    minZ: 0,
    maxZ: 0,
  };

  private attachedView: any = null;
  private orthoCamera: THREE.OrthographicCamera | null = null;
  private perspectiveCamera: THREE.PerspectiveCamera | null = null;
  private controlsChangeHandler: (() => void) | null = null;
  private boundControls: any = null;
  private rafTransitionId: number | null = null;
  private listeners = new Set<(state: DwgOrientationState) => void>();

  public getState(): DwgOrientationState {
    return { ...this.state };
  }

  public subscribe(listener: (state: DwgOrientationState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitState(): void {
    const snapshot = this.getState();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  public setElevationMeta(meta: { hasNonZeroZ?: boolean; has3dElevationInCache?: boolean }): void {
    let changed = false;
    if (typeof meta.hasNonZeroZ === 'boolean' && meta.hasNonZeroZ !== this.state.hasNonZeroZ) {
      this.state.hasNonZeroZ = meta.hasNonZeroZ;
      changed = true;
    }
    if (
      typeof meta.has3dElevationInCache === 'boolean' &&
      meta.has3dElevationInCache !== this.state.has3dElevationInCache
    ) {
      this.state.has3dElevationInCache = meta.has3dElevationInCache;
      changed = true;
    }
    if (changed) this.emitState();
  }

  public updateDrawingBounds(bounds: Partial<DwgBounds3D>): void {
    this.bounds = {
      minX: Number.isFinite(bounds.minX) ? (bounds.minX as number) : this.bounds.minX,
      maxX: Number.isFinite(bounds.maxX) ? (bounds.maxX as number) : this.bounds.maxX,
      minY: Number.isFinite(bounds.minY) ? (bounds.minY as number) : this.bounds.minY,
      maxY: Number.isFinite(bounds.maxY) ? (bounds.maxY as number) : this.bounds.maxY,
      minZ: Number.isFinite(bounds.minZ) ? (bounds.minZ as number) : this.bounds.minZ,
      maxZ: Number.isFinite(bounds.maxZ) ? (bounds.maxZ as number) : this.bounds.maxZ,
    };
    const hasZ =
      Math.abs(this.bounds.minZ) > 1e-4 || Math.abs(this.bounds.maxZ) > 1e-4;
    if (hasZ && !this.state.hasNonZeroZ) {
      this.state.hasNonZeroZ = true;
    }
    this.applySafeClippingPlanes();
  }

  /**
   * 绑定到指定的 AcTrView2d 实例并同步初始相机状态。
   */
  public attachView(view: any): void {
    if (!view) return;
    if (this.attachedView !== view) {
      this.detachControlsListener();
      this.attachedView = view;
      this.orthoCamera = null;
      this.perspectiveCamera = null;
    }

    const layoutView = this.getActiveLayoutView(view);
    const currentCam = layoutView?._camera?.internalCamera || view.internalCamera;
    if (currentCam?.isOrthographicCamera && !this.orthoCamera) {
      this.orthoCamera = currentCam as THREE.OrthographicCamera;
    }

    const controls = this.getControls(view);
    if (controls && controls !== this.boundControls) {
      this.detachControlsListener();
      this.boundControls = controls;
      this.controlsChangeHandler = () => {
        this.syncAnglesFromActiveCamera();
      };
      controls.addEventListener?.('change', this.controlsChangeHandler);
    }

    this.applySafeClippingPlanes();
    this.applyControlsConfiguration();
  }

  public resetForNewDrawing(): void {
    this.cancelTransition();
    this.restoreSceneZScale();
    const prevTool = this.state.interactiveTool === 'orbit' ? 'pan' : this.state.interactiveTool;
    this.state = {
      ...createInitialOrientationState(),
      interactiveTool: prevTool,
    };
    if (this.attachedView) {
      this.switchInternalCamera('orthographic');
      const cam = this.getActiveThreeCamera(this.attachedView);
      const controls = this.getControls(this.attachedView);
      if (cam) {
        cam.up.set(0, 1, 0);
        this.syncControlsUpQuaternion(controls, cam);
      }
      this.applyControlsConfiguration();
    }
    this.emitState();
  }

  public dispose(): void {
    this.cancelTransition();
    this.restoreSceneZScale();
    this.detachControlsListener();
    this.attachedView = null;
    this.orthoCamera = null;
    this.perspectiveCamera = null;
    this.listeners.clear();
  }

  private detachControlsListener(): void {
    if (this.boundControls && this.controlsChangeHandler) {
      this.boundControls.removeEventListener?.('change', this.controlsChangeHandler);
    }
    this.boundControls = null;
    this.controlsChangeHandler = null;
  }

  private getActiveLayoutView(view: any): any {
    return view?.activeLayoutView || null;
  }

  private getControls(view: any): any {
    return view?.activeLayoutView?._cameraControls || view?._cameraControls || null;
  }

  private getActiveThreeCamera(view: any): THREE.Camera | null {
    return (
      view?.activeLayoutView?._camera?.internalCamera ||
      view?.internalCamera ||
      null
    );
  }

  private getFrustumHalfHeight(view: any): number {
    const layoutView = this.getActiveLayoutView(view);
    const frustum = layoutView?._frustum || view?._frustum;
    if (typeof frustum === 'number' && frustum > 0) return frustum;
    const h = view?.height || layoutView?.height || 600;
    return Math.max(h / 2, 1);
  }

  private getViewportAspect(view: any): number {
    const layoutView = this.getActiveLayoutView(view);
    const w = layoutView?.width || view?.width || 1200;
    const h = layoutView?.height || view?.height || 800;
    return Math.max(w, 1) / Math.max(h, 1);
  }

  /**
   * 修改 camera.up 后必须同步刷新 OrbitControls 内部的 _quat 与 _quatInverse，
   * 否则轨道轴仍锁死在初始 (0,1,0) 导致旋转翻转或死锁。
   */
  private syncControlsUpQuaternion(controls: any, camera: THREE.Camera): void {
    if (!controls || !camera) return;
    if (controls._quat && typeof controls._quat.setFromUnitVectors === 'function') {
      controls._quat.setFromUnitVectors(camera.up, new THREE.Vector3(0, 1, 0));
      if (controls._quatInverse && typeof controls._quatInverse.copy === 'function') {
        controls._quatInverse.copy(controls._quat).invert();
      }
    }
    controls.update?.();
  }

  public applySafeClippingPlanes(): void {
    const view = this.attachedView;
    if (!view) return;
    const cam = this.getActiveThreeCamera(view) as any;
    const controls = this.getControls(view);
    if (!cam) return;

    const width = Math.abs(this.bounds.maxX - this.bounds.minX);
    const height = Math.abs(this.bounds.maxY - this.bounds.minY);
    const target = controls?.target instanceof THREE.Vector3
      ? controls.target
      : new THREE.Vector3(
          (this.bounds.minX + this.bounds.maxX) / 2,
          (this.bounds.minY + this.bounds.maxY) / 2,
          (this.bounds.minZ + this.bounds.maxZ) / 2
        );
    const dist = cam.position.distanceTo(target);
    const clip = computeSafeClippingPlanes({
      width,
      height,
      minZ: this.bounds.minZ,
      maxZ: this.bounds.maxZ,
      cameraDistance: dist,
      projectionMode: this.state.projectionMode,
    });

    if (cam.isOrthographicCamera) {
      cam.near = clip.near;
      cam.far = clip.far;
      // 若相机在正顶视模式下仍停留在默认 z=500 且低于高程最大值，自动拉升至包围盒上方安全轨道距离
      if (this.state.dimensionMode === '2d') {
        const minSafeZ = (Number.isFinite(this.bounds.maxZ) ? this.bounds.maxZ : 0) + clip.orbitDist;
        if (cam.position.z < minSafeZ) {
          cam.position.z = minSafeZ;
        }
      }
      cam.updateProjectionMatrix?.();
    } else if (cam.isPerspectiveCamera) {
      cam.aspect = this.getViewportAspect(view);
      cam.near = clip.near;
      cam.far = clip.far;
      cam.updateProjectionMatrix?.();
    }
    this.syncAxesGizmoCamera(cam);
    view._isDirty = true;
  }

  private syncAxesGizmoCamera(camera: THREE.Camera): void {
    const layoutView = this.getActiveLayoutView(this.attachedView);
    const gizmo = layoutView?._axesGizmo;
    if (!gizmo || typeof gizmo !== 'object') return;
    if ('camera' in gizmo) {
      gizmo.camera = camera;
    }
    if (gizmo.options && typeof gizmo.options === 'object') {
      gizmo.options.hasZAxis = this.state.dimensionMode === '3d';
    }
  }

  public setInteractiveTool(tool: DwgInteractiveTool): void {
    const normalized: DwgInteractiveTool =
      this.state.dimensionMode === '2d' && tool === 'orbit' ? 'pan' : tool;
    this.state.interactiveTool = normalized;
    this.applyControlsConfiguration();
    this.emitState();
  }

  /**
   * 应用当前模式下的 OrbitControls 旋转与鼠标映射（必须在外部改完 view.mode 后调用以防被覆盖）。
   */
  public applyControlsConfiguration(): void {
    const view = this.attachedView;
    if (!view) return;
    const controls = this.getControls(view);
    if (!controls) return;

    if (this.state.dimensionMode === '2d') {
      controls.enableRotate = false;
      controls.screenSpacePanning = true;
      controls.maxPolarAngle = Math.PI;
      if (controls.mouseButtons) {
        if (this.state.interactiveTool === 'select') {
          delete controls.mouseButtons.LEFT;
        } else {
          controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
        }
        controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
        delete controls.mouseButtons.RIGHT;
      }
    } else {
      controls.enableRotate = true;
      controls.screenSpacePanning = true;
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = Math.PI;
      if (controls.mouseButtons) {
        if (this.state.interactiveTool === 'orbit') {
          controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
        } else if (this.state.interactiveTool === 'pan') {
          controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
        } else {
          delete controls.mouseButtons.LEFT;
        }
        controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
        controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
      }
    }
    controls.update?.();
    view._isDirty = true;
  }

  /**
   * 切换 2D 俯视模式与 3D 自由轨道模式。
   */
  public setDimensionMode(mode: DwgDimensionMode): void {
    if (this.state.dimensionMode === mode) return;
    this.state.dimensionMode = mode;

    if (mode === '2d') {
      this.state.projectionMode = 'orthographic';
      this.switchInternalCamera('orthographic');
      if (this.state.interactiveTool === 'orbit') {
        this.state.interactiveTool = 'pan';
      }
      this.transitionToPreset('top', this.state.planarRollDeg);
    } else {
      this.restoreSceneZScale();
      if (this.state.interactiveTool === 'pan') {
        this.state.interactiveTool = 'orbit';
      }
      this.transitionToPreset('iso-ne', 0);
    }

    this.applyControlsConfiguration();
    this.emitState();
  }

  /**
   * 3D 模式下在正交投影与透视投影间无缝切换，并自动换算视距与等效线宽缩放。
   */
  public setProjectionMode(mode: DwgProjectionMode): void {
    if (this.state.dimensionMode === '2d' && mode === 'perspective') {
      this.setDimensionMode('3d');
    }
    if (this.state.projectionMode === mode) return;
    this.state.projectionMode = mode;
    this.switchInternalCamera(mode);
    this.applySafeClippingPlanes();
    this.applyControlsConfiguration();
    this.emitState();
  }

  private switchInternalCamera(targetMode: DwgProjectionMode): void {
    const view = this.attachedView;
    if (!view) return;
    const layoutView = this.getActiveLayoutView(view);
    const acCamera = layoutView?._camera;
    const controls = this.getControls(view);
    if (!acCamera) return;

    if (!this.orthoCamera && acCamera.internalCamera?.isOrthographicCamera) {
      this.orthoCamera = acCamera.internalCamera as THREE.OrthographicCamera;
    }
    const ortho = this.orthoCamera;
    if (!ortho) return;

    const frustum = this.getFrustumHalfHeight(view);
    const aspect = this.getViewportAspect(view);
    const target: THREE.Vector3 =
      controls?.target instanceof THREE.Vector3
        ? controls.target.clone()
        : new THREE.Vector3(
            (this.bounds.minX + this.bounds.maxX) / 2,
            (this.bounds.minY + this.bounds.maxY) / 2,
            (this.bounds.minZ + this.bounds.maxZ) / 2
          );

    if (targetMode === 'perspective') {
      const currentPos = acCamera._camera?.position?.clone() || ortho.position.clone();
      const currentUp = acCamera._camera?.up?.clone() || ortho.up.clone();
      const offsetDir = currentPos.clone().sub(target);
      if (offsetDir.lengthSq() < 1e-8) offsetDir.set(0, 0, 1);
      offsetDir.normalize();

      // 使透视视距下在目标平面上的可见高度与正交模式下 2 * frustum / ortho.zoom 保持一致
      const orthoZoom = Math.max(ortho.zoom || 1, 1e-6);
      const halfVisibleWorldHeight = frustum / orthoZoom;
      const desiredDist = Math.max(halfVisibleWorldHeight / PERSPECTIVE_TAN_HALF_FOV, 1);

      const clip = computeSafeClippingPlanes({
        width: Math.abs(this.bounds.maxX - this.bounds.minX),
        height: Math.abs(this.bounds.maxY - this.bounds.minY),
        minZ: this.bounds.minZ,
        maxZ: this.bounds.maxZ,
        cameraDistance: desiredDist,
        projectionMode: 'perspective',
      });

      if (!this.perspectiveCamera) {
        this.perspectiveCamera = new THREE.PerspectiveCamera(
          PERSPECTIVE_FOV_DEG,
          aspect,
          clip.near,
          clip.far
        );
      } else {
        this.perspectiveCamera.aspect = aspect;
        this.perspectiveCamera.near = clip.near;
        this.perspectiveCamera.far = clip.far;
      }

      const persp = this.perspectiveCamera;
      persp.position.copy(target).addScaledVector(offsetDir, desiredDist);
      persp.up.copy(currentUp);
      persp.zoom = 1;
      persp.lookAt(target);
      persp.updateProjectionMatrix();

      acCamera._camera = persp;
      // [01_dwg_render Stage2] 覆盖 zoom getter/setter 使 AcTrRenderer.updateCameraZoomUniform 动态读取等效正交缩放，不污染 PerspectiveCamera.zoom=1
      Object.defineProperty(acCamera, 'zoom', {
        configurable: true,
        get: () => {
          const liveControls = this.getControls(view);
          const liveTarget =
            liveControls?.target instanceof THREE.Vector3 ? liveControls.target : target;
          const liveFrustum = this.getFrustumHalfHeight(view);
          const dist = Math.max(persp.position.distanceTo(liveTarget), 1e-3);
          return liveFrustum / (dist * PERSPECTIVE_TAN_HALF_FOV);
        },
        set: () => {
          // 透视模式下通过 OrbitControls 调整距离，保持 persp.zoom = 1
        },
      });

      if (controls) {
        controls.object = persp;
        this.syncControlsUpQuaternion(controls, persp);
      }
      this.syncAxesGizmoCamera(persp);
    } else {
      const currentCam = acCamera._camera as THREE.Camera | undefined;
      if (currentCam && currentCam !== ortho) {
        const currentPos = currentCam.position.clone();
        const currentUp = currentCam.up.clone();
        const dist = Math.max(currentPos.distanceTo(target), 1e-3);
        const halfVisibleWorldHeight = dist * PERSPECTIVE_TAN_HALF_FOV;
        ortho.zoom = Math.max(frustum / Math.max(halfVisibleWorldHeight, 1e-6), 1e-6);
        ortho.position.copy(currentPos);
        ortho.up.copy(currentUp);
        ortho.lookAt(target);
      }
      // 恢复 AcTrCamera 标准 zoom 访问器绑定到正交相机
      Object.defineProperty(acCamera, 'zoom', {
        configurable: true,
        get: () => ortho.zoom,
        set: (value: number) => {
          ortho.zoom = value;
        },
      });
      acCamera._camera = ortho;
      ortho.updateProjectionMatrix();

      if (controls) {
        controls.object = ortho;
        this.syncControlsUpQuaternion(controls, ortho);
      }
      this.syncAxesGizmoCamera(ortho);
    }

    view._isDirty = true;
  }

  /**
   * 2D 模式下调整平面旋转角（支持顺/逆时针 90° 或任意角度）。
   */
  public setPlanarRoll(deg: number): void {
    const normalized = normalizeAngleDeg(deg);
    this.state.planarRollDeg = normalized;
    if (this.state.dimensionMode !== '2d') {
      this.state.dimensionMode = '2d';
      this.state.projectionMode = 'orthographic';
      this.switchInternalCamera('orthographic');
      this.applyControlsConfiguration();
    }

    const view = this.attachedView;
    const cam = this.getActiveThreeCamera(view);
    const controls = this.getControls(view);
    if (cam && controls) {
      const target = controls.target instanceof THREE.Vector3
        ? controls.target.clone()
        : new THREE.Vector3(0, 0, 0);
      const clip = computeSafeClippingPlanes({
        width: Math.abs(this.bounds.maxX - this.bounds.minX),
        height: Math.abs(this.bounds.maxY - this.bounds.minY),
        minZ: this.bounds.minZ,
        maxZ: this.bounds.maxZ,
        projectionMode: 'orthographic',
      });
      const upVec = compute2dCameraUpVector(normalized);
      cam.position.set(target.x, target.y, target.z + clip.orbitDist);
      cam.up.set(upVec.x, upVec.y, upVec.z);
      cam.lookAt(target);
      (cam as THREE.OrthographicCamera | THREE.PerspectiveCamera).updateProjectionMatrix?.();
      this.syncControlsUpQuaternion(controls, cam);
      view._isDirty = true;
    }

    this.state.azimuthDeg = 0;
    this.state.polarDeg = 0;
    this.emitState();
  }

  public rotate2dBy(deltaDeg: number): void {
    this.setPlanarRoll(this.state.planarRollDeg + deltaDeg);
  }

  /**
   * 一键跳转六视图 / 等轴测视角。点击非顶视图预设时自动切入 3D 模式。
   */
  public setViewPreset(preset: DwgViewPreset): void {
    if (preset === 'top' && this.state.dimensionMode === '2d') {
      this.setPlanarRoll(0);
      return;
    }
    if (preset !== 'top' && this.state.dimensionMode !== '3d') {
      this.restoreSceneZScale();
      this.state.dimensionMode = '3d';
      if (this.state.interactiveTool === 'pan') {
        this.state.interactiveTool = 'orbit';
      }
      this.applyControlsConfiguration();
    }
    this.transitionToPreset(preset, 0);
    this.emitState();
  }

  /**
   * [01_dwg_render Stage2] 将 2D 临时压平引起的场景 Z 轴缩放复位为 1，防止污染 3D 视角、换图或销毁后的视图状态。
   */
  private restoreSceneZScale(): void {
    const view = this.attachedView;
    const internalScene = view?._scene?.internalScene;
    if (internalScene && internalScene.scale) {
      if (internalScene.scale.z !== 1 || this.state.isFlattened2dPreview) {
        internalScene.scale.z = 1;
        internalScene.updateMatrixWorld?.(true);
        view._isDirty = true;
      }
    }
    this.state.isFlattened2dPreview = false;
  }

  public setFlattened2dPreview(flattened: boolean): void {
    if (!flattened) {
      this.restoreSceneZScale();
      this.emitState();
      return;
    }
    this.state.isFlattened2dPreview = true;
    const view = this.attachedView;
    const internalScene = view?._scene?.internalScene;
    if (internalScene && internalScene.scale) {
      internalScene.scale.z = 0.0001;
      internalScene.updateMatrixWorld?.(true);
      view._isDirty = true;
    }
    this.emitState();
  }

  private cancelTransition(): void {
    if (this.rafTransitionId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafTransitionId);
      this.rafTransitionId = null;
    }
  }

  private transitionToPreset(preset: DwgViewPreset, planarRollDeg: number): void {
    const view = this.attachedView;
    if (!view) return;
    const cam = this.getActiveThreeCamera(view) as any;
    const controls = this.getControls(view);
    if (!cam || !controls) return;

    this.cancelTransition();

    const basis = getPresetCameraBasis(preset);
    const target: THREE.Vector3 =
      controls.target instanceof THREE.Vector3
        ? controls.target.clone()
        : new THREE.Vector3(
            (this.bounds.minX + this.bounds.maxX) / 2,
            (this.bounds.minY + this.bounds.maxY) / 2,
            (this.bounds.minZ + this.bounds.maxZ) / 2
          );
    // 2D 首次切换 3D 时若 target.z=0 且图纸高程在远处，锚定至 medianZ/中心 Z 保证围绕图元旋转不偏飞
    if (Math.abs(target.z) < 1e-6 && (Math.abs(this.bounds.minZ) > 1e-4 || Math.abs(this.bounds.maxZ) > 1e-4)) {
      target.z = (this.bounds.minZ + this.bounds.maxZ) / 2;
      controls.target.copy(target);
    }

    const clip = computeSafeClippingPlanes({
      width: Math.abs(this.bounds.maxX - this.bounds.minX),
      height: Math.abs(this.bounds.maxY - this.bounds.minY),
      minZ: this.bounds.minZ,
      maxZ: this.bounds.maxZ,
      projectionMode: this.state.projectionMode,
    });

    const currentDist = cam.position.distanceTo(target);
    const desiredDist =
      this.state.projectionMode === 'perspective'
        ? Math.max(currentDist, 10)
        : Math.max(currentDist, clip.orbitDist);

    const endPos = target
      .clone()
      .add(new THREE.Vector3(basis.direction.x, basis.direction.y, basis.direction.z).multiplyScalar(desiredDist));
    const endUp =
      preset === 'top' && this.state.dimensionMode === '2d'
        ? new THREE.Vector3(
            compute2dCameraUpVector(planarRollDeg).x,
            compute2dCameraUpVector(planarRollDeg).y,
            0
          )
        : new THREE.Vector3(basis.up.x, basis.up.y, basis.up.z);

    this.state.azimuthDeg = basis.azimuthDeg;
    this.state.polarDeg = basis.polarDeg;

    if (typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') {
      cam.position.copy(endPos);
      cam.up.copy(endUp);
      cam.lookAt(target);
      this.syncControlsUpQuaternion(controls, cam);
      this.applySafeClippingPlanes();
      return;
    }

    const startPos = cam.position.clone();
    const startUp = cam.up.clone();
    const startTime = performance.now();
    const durationMs = 220;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);

      cam.position.lerpVectors(startPos, endPos, eased);
      // 保持与目标点距离恒定，沿球面插值防止正交/透视视口中间帧缩放闪跳
      const dir = cam.position.clone().sub(target);
      if (dir.lengthSq() > 1e-8) {
        dir.normalize().multiplyScalar(THREE.MathUtils.lerp(currentDist || desiredDist, desiredDist, eased));
        cam.position.copy(target).add(dir);
      }
      cam.up.lerpVectors(startUp, endUp, eased).normalize();
      if (cam.up.lengthSq() < 1e-8) cam.up.copy(endUp);
      cam.lookAt(target);
      this.syncControlsUpQuaternion(controls, cam);
      view._isDirty = true;

      if (t < 1) {
        this.rafTransitionId = requestAnimationFrame(tick);
      } else {
        this.rafTransitionId = null;
        cam.position.copy(endPos);
        cam.up.copy(endUp);
        cam.lookAt(target);
        this.syncControlsUpQuaternion(controls, cam);
        this.applySafeClippingPlanes();
        this.emitState();
      }
    };

    this.rafTransitionId = requestAnimationFrame(tick);
  }

  private syncAnglesFromActiveCamera(): void {
    const view = this.attachedView;
    if (!view || this.rafTransitionId !== null) return;
    const cam = this.getActiveThreeCamera(view);
    const controls = this.getControls(view);
    if (!cam || !controls) return;

    if (this.state.dimensionMode === '2d') {
      return;
    }

    const target = controls.target instanceof THREE.Vector3 ? controls.target : new THREE.Vector3();
    const offset = cam.position.clone().sub(target);
    const { azimuthDeg, polarDeg } = computeOrbitAnglesFromOffset(offset.x, offset.y, offset.z);

    if (cam instanceof THREE.PerspectiveCamera) {
      this.applySafeClippingPlanes();
    }

    if (
      Math.abs(azimuthDeg - this.state.azimuthDeg) > 0.2 ||
      Math.abs(polarDeg - this.state.polarDeg) > 0.2
    ) {
      this.state.azimuthDeg = azimuthDeg;
      this.state.polarDeg = polarDeg;
      this.emitState();
    }
  }
}
