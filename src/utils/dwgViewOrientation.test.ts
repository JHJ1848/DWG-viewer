import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  compute2dCameraUpVector,
  computeOrbitAnglesFromOffset,
  computeSafeClippingPlanes,
  createInitialOrientationState,
  DwgViewOrientationController,
  getPresetCameraBasis,
  normalizeAngleDeg,
} from '../core/dwgViewOrientation.ts';

test('[01_dwg_render Stage2] normalizeAngleDeg wraps arbitrary degrees into [-180, 180)', () => {
  assert.equal(normalizeAngleDeg(0), 0);
  assert.equal(normalizeAngleDeg(90), 90);
  assert.equal(normalizeAngleDeg(-90), -90);
  assert.equal(normalizeAngleDeg(180), -180);
  assert.equal(normalizeAngleDeg(-180), -180);
  assert.equal(normalizeAngleDeg(270), -90);
  assert.equal(normalizeAngleDeg(450), 90);
  assert.equal(normalizeAngleDeg(-270), 90);
  assert.equal(normalizeAngleDeg(Number.NaN), 0);
});

test('[01_dwg_render Stage2] compute2dCameraUpVector maps planar roll angles accurately', () => {
  assert.deepEqual(compute2dCameraUpVector(0), { x: 0, y: 1, z: 0 });
  const cw90 = compute2dCameraUpVector(90);
  assert.ok(Math.abs(cw90.x + 1) < 1e-6);
  assert.equal(cw90.y, 0);
  assert.equal(cw90.z, 0);

  const ccw90 = compute2dCameraUpVector(-90);
  assert.ok(Math.abs(ccw90.x - 1) < 1e-6);
  assert.equal(ccw90.y, 0);

  const flip180 = compute2dCameraUpVector(180);
  assert.equal(flip180.x, 0);
  assert.ok(Math.abs(flip180.y + 1) < 1e-6);
});

test('[01_dwg_render Stage2] computeSafeClippingPlanes prevents CGCS2000 & Z=3000m terrain clipping', () => {
  // High-elevation surveying drawing (Z = 500m..3000m, 4km span) in orthographic mode
  const orthoTerrain = computeSafeClippingPlanes({
    width: 4000,
    height: 3200,
    minZ: 500,
    maxZ: 3000,
    projectionMode: 'orthographic',
  });
  assert.equal(orthoTerrain.span, 4000);
  assert.equal(orthoTerrain.orbitDist, 10000);
  assert.ok(orthoTerrain.near <= -100000);
  assert.ok(orthoTerrain.far >= 200000);

  // Perspective clipping scales dynamically with camera distance
  const persp = computeSafeClippingPlanes({
    width: 200,
    height: 150,
    minZ: 0,
    maxZ: 45,
    cameraDistance: 800,
    projectionMode: 'perspective',
  });
  assert.ok(persp.near > 0 && persp.near < 1);
  assert.ok(persp.far >= 160000);
});

test('[01_dwg_render Stage2] CAD Z-up preset vectors and orbit angle extraction remain consistent', () => {
  const initial = createInitialOrientationState();
  assert.equal(initial.dimensionMode, '2d');
  assert.equal(initial.projectionMode, 'orthographic');
  assert.equal(initial.planarRollDeg, 0);

  const top = getPresetCameraBasis('top');
  assert.deepEqual(top.direction, { x: 0, y: 0, z: 1 });
  assert.deepEqual(top.up, { x: 0, y: 1, z: 0 });

  const front = getPresetCameraBasis('front');
  assert.deepEqual(front.direction, { x: 0, y: -1, z: 0 });
  assert.deepEqual(front.up, { x: 0, y: 0, z: 1 });
  assert.deepEqual(computeOrbitAnglesFromOffset(0, -100, 0), { azimuthDeg: 0, polarDeg: 90 });

  const right = getPresetCameraBasis('right');
  assert.deepEqual(right.direction, { x: 1, y: 0, z: 0 });
  assert.deepEqual(computeOrbitAnglesFromOffset(100, 0, 0), { azimuthDeg: 90, polarDeg: 90 });

  const isoNe = getPresetCameraBasis('iso-ne');
  assert.ok(isoNe.direction.x > 0 && isoNe.direction.y < 0 && isoNe.direction.z > 0);
  const extracted = computeOrbitAnglesFromOffset(
    isoNe.direction.x * 500,
    isoNe.direction.y * 500,
    isoNe.direction.z * 500
  );
  assert.ok(Math.abs(extracted.azimuthDeg - 45) < 0.2);
  assert.ok(Math.abs(extracted.polarDeg - 54.74) < 0.2);
});

test('[01_dwg_render Stage2] DwgViewOrientationController restores scene Z scale on 3D/preset/reset/dispose', () => {
  const createMockView = () => {
    const cam = new THREE.OrthographicCamera(-500, 500, 500, -500, 0.1, 1000);
    cam.position.set(0, 0, 500);
    let matrixUpdateCount = 0;
    const acCamera = {
      internalCamera: cam,
      _camera: cam,
      get zoom() {
        return cam.zoom;
      },
      set zoom(val: number) {
        cam.zoom = val;
      },
    };
    const controls = {
      object: cam as THREE.Camera,
      target: new THREE.Vector3(0, 0, 0),
      mouseButtons: {} as Record<string, number>,
      enableRotate: false,
      screenSpacePanning: true,
      minPolarAngle: 0,
      maxPolarAngle: Math.PI,
      _quat: new THREE.Quaternion(),
      _quatInverse: new THREE.Quaternion(),
      update() {},
      addEventListener() {},
      removeEventListener() {},
    };
    const internalScene = {
      scale: { x: 1, y: 1, z: 1 },
      updateMatrixWorld() {
        matrixUpdateCount += 1;
      },
    };
    return {
      view: {
        width: 1000,
        height: 800,
        _isDirty: false,
        _scene: { internalScene },
        activeLayoutView: {
          width: 1000,
          height: 800,
          _frustum: 400,
          _camera: acCamera,
          _cameraControls: controls,
        },
      },
      internalScene,
      getMatrixUpdateCount: () => matrixUpdateCount,
    };
  };

  // 1) 切入 3D 时复位
  const case1 = createMockView();
  const ctrl1 = new DwgViewOrientationController();
  ctrl1.attachView(case1.view);
  ctrl1.setFlattened2dPreview(true);
  assert.equal(case1.internalScene.scale.z, 0.0001);
  assert.equal(ctrl1.getState().isFlattened2dPreview, true);
  ctrl1.setDimensionMode('3d');
  assert.equal(case1.internalScene.scale.z, 1);
  assert.equal(ctrl1.getState().isFlattened2dPreview, false);

  // 2) 在 2D 下点击非 top 预设切入 3D 时复位
  ctrl1.setDimensionMode('2d');
  ctrl1.setFlattened2dPreview(true);
  assert.equal(case1.internalScene.scale.z, 0.0001);
  ctrl1.setViewPreset('iso-ne');
  assert.equal(case1.internalScene.scale.z, 1);
  assert.equal(ctrl1.getState().isFlattened2dPreview, false);

  // 3) resetForNewDrawing 时复位
  ctrl1.setDimensionMode('2d');
  ctrl1.setFlattened2dPreview(true);
  assert.equal(case1.internalScene.scale.z, 0.0001);
  ctrl1.resetForNewDrawing();
  assert.equal(case1.internalScene.scale.z, 1);
  assert.equal(ctrl1.getState().isFlattened2dPreview, false);

  // 4) dispose 时复位
  const updatesBeforeDispose = case1.getMatrixUpdateCount();
  ctrl1.setFlattened2dPreview(true);
  assert.equal(case1.internalScene.scale.z, 0.0001);
  ctrl1.dispose();
  assert.equal(case1.internalScene.scale.z, 1);
  assert.equal(ctrl1.getState().isFlattened2dPreview, false);
  assert.ok(case1.getMatrixUpdateCount() > updatesBeforeDispose);
});
