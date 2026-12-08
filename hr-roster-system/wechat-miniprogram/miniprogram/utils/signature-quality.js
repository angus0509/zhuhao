function createSignatureTracker() {
  return {
    strokeCount: 0,
    pointCount: 0,
    pathLength: 0,
    directionChanges: 0,
    bounds: null,
    lastPoint: null,
    lastAngle: null
  };
}

function includePoint(tracker, point) {
  if (!tracker.bounds) {
    tracker.bounds = { minX: point.x, maxX: point.x, minY: point.y, maxY: point.y };
    return;
  }
  tracker.bounds.minX = Math.min(tracker.bounds.minX, point.x);
  tracker.bounds.maxX = Math.max(tracker.bounds.maxX, point.x);
  tracker.bounds.minY = Math.min(tracker.bounds.minY, point.y);
  tracker.bounds.maxY = Math.max(tracker.bounds.maxY, point.y);
}

function startStroke(tracker, point) {
  tracker.strokeCount += 1;
  tracker.pointCount += 1;
  tracker.lastPoint = point;
  tracker.lastAngle = null;
  includePoint(tracker, point);
}

function addPoint(tracker, point) {
  if (!tracker.lastPoint) return;
  const dx = point.x - tracker.lastPoint.x;
  const dy = point.y - tracker.lastPoint.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return;
  const angle = Math.atan2(dy, dx);
  if (tracker.lastAngle !== null) {
    let difference = Math.abs(angle - tracker.lastAngle);
    if (difference > Math.PI) difference = (Math.PI * 2) - difference;
    if (difference >= Math.PI / 5) tracker.directionChanges += 1;
  }
  tracker.pathLength += distance;
  tracker.pointCount += 1;
  tracker.lastPoint = point;
  tracker.lastAngle = angle;
  includePoint(tracker, point);
}

function endStroke(tracker) {
  tracker.lastPoint = null;
  tracker.lastAngle = null;
}

function validateSignatureQuality(tracker, signedName) {
  const nameLength = Array.from(String(signedName || '').trim()).length;
  if (!nameLength) return { valid: false, message: '员工姓名缺失，请联系HR核对档案' };
  const bounds = tracker?.bounds;
  const width = bounds ? bounds.maxX - bounds.minX : 0;
  const height = bounds ? bounds.maxY - bounds.minY : 0;
  const minStrokes = Math.max(2, Math.min(6, nameLength + 1));
  const minPoints = Math.max(8, nameLength * 4);
  const minPathLength = Math.max(120, nameLength * 55);
  const minDirectionChanges = Math.max(1, nameLength - 1);

  if (!tracker || tracker.strokeCount < minStrokes || tracker.pointCount < minPoints
    || tracker.pathLength < minPathLength || width < 80 || height < 30
    || tracker.directionChanges < minDirectionChanges) {
    return { valid: false, message: `请按档案姓名“${signedName}”规范手写并重新签字` };
  }
  return { valid: true, message: '' };
}

module.exports = {
  createSignatureTracker,
  startStroke,
  addPoint,
  endStroke,
  validateSignatureQuality
};
