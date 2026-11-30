// Can this device show the 3D screens? They are always optional: the list does the same job.
import { calm } from './motion';
import { prefs } from './prefs';

let able = null;
function hasWebgl() {
  if (able !== null) return able;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    able = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    able = false;
  }
  return able;
}

export const can3d = () => prefs.get().three && !calm() && hasWebgl();
