import type {AcApDocManager} from '@mlightcad/cad-simple-viewer';
import {Vector3} from 'three';
import type {Point} from '../model';
import type {NativeDrawing} from '../nativeDrawing';

export function drawingView() {
  const manager = (window as Window & {__cadDocManager?: AcApDocManager}).__cadDocManager;
  const view = manager?.mainView || manager?.curView;
  if (!view?.internalCamera || !view.width || !view.height) throw new Error('DOCUMENT_NOT_READY');
  return view;
}

/** MLightCAD's 2D projector always inserts z=0. Use the live Three camera for elevated geometry. */
export function projectPoint(p: Point, native: NativeDrawing, is3d: boolean): Point {
  if (!is3d) return native.worldToScreen(p);
  const view = drawingView();
  const camera = view.internalCamera;
  const clip = new Vector3(p.x, p.y, p.z ?? 0).applyMatrix4(view.internalScene.matrixWorld)
    .applyMatrix4(camera.matrixWorldInverse);
  if (camera.type === 'PerspectiveCamera' && clip.z >= 0) return {x: NaN, y: NaN};
  clip.applyMatrix4(camera.projectionMatrix);
  const result = view.canvasToContainer({
    x: (clip.x + 1) * view.width / 2, y: (1 - clip.y) * view.height / 2,
  });
  return {x: result.x, y: result.y};
}

/** Undo CSS origin and camera projection, intersecting the cursor ray with the active XY work plane. */
export function screenToPlane(p: Point, native: NativeDrawing, is3d: boolean, elevation = 0): Point {
  if (!is3d) return {...native.screenToWorld(p), z: elevation};
  const view = drawingView(), camera = view.internalCamera;
  const origin = view.canvasToContainer({x: 0, y: 0});
  const x = (p.x - origin.x) * 2 / view.width - 1;
  const y = 1 - (p.y - origin.y) * 2 / view.height;
  const toLocal = view.internalScene.matrixWorld.clone().invert();
  const near = new Vector3(x, y, -1).unproject(camera).applyMatrix4(toLocal);
  const ray = new Vector3(x, y, 1).unproject(camera).applyMatrix4(toLocal).sub(near);
  if (Math.abs(ray.z) <= ray.length() * 1e-9) throw new Error('PLANE_EDGE_ON');
  const t = (elevation - near.z) / ray.z;
  if (camera.type === 'PerspectiveCamera' && t < 0) throw new Error('PLANE_BEHIND_CAMERA');
  return {x: near.x + ray.x * t, y: near.y + ray.y * t, z: elevation};
}
