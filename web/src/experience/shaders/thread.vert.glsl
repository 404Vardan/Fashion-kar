attribute vec2 aUvRef;
attribute float aSeed;
attribute float aIsContour;

uniform sampler2D uPositionTex;
uniform sampler2D uVelocityTex;
uniform sampler2D uTargetATex;
uniform sampler2D uTargetBTex;
uniform float uMorphT;
uniform float uWeaveAlign;
uniform float uFocusDist;
uniform float uDofStrength;
uniform vec2 uResolution;
uniform vec2 uPointerNdc;
uniform float uTorch;

varying vec2 vQuadUv;
varying float vSeed;
varying float vRole;
varying float vFlash;
varying float vBlur;
varying float vContour;
varying vec2 vFabricUv;
varying float vTorch;

void main() {
  vQuadUv = uv;
  vSeed = aSeed;
  vContour = aIsContour;

  vec4 posData = texture2D(uPositionTex, aUvRef);
  vec4 velData = texture2D(uVelocityTex, aUvRef);
  vec4 tA = texture2D(uTargetATex, aUvRef);
  vec4 tB = texture2D(uTargetBTex, aUvRef);

  vRole = mix(tA.w, tB.w, uMorphT);
  vFlash = velData.w;
  vFabricUv = aUvRef;

  vec4 mvPosition = modelViewMatrix * vec4(posData.xyz, 1.0);
  float dist = max(0.5, -mvPosition.z);

  // Depth-of-field softening for close cloth in Act 2
  float coc = abs(dist - uFocusDist) * uDofStrength;
  vBlur = clamp(coc, 0.0, 1.0);

  vec4 clipPos = projectionMatrix * mvPosition;
  vec4 mvNext = modelViewMatrix * vec4(posData.xyz + velData.xyz * 0.045, 1.0);
  vec4 clipNext = projectionMatrix * mvNext;

  vec2 ndcPos = clipPos.xy / max(0.0001, clipPos.w);
  vec2 ndcNext = clipNext.xy / max(0.0001, clipNext.w);
  vec2 screenVel = (ndcNext - ndcPos) * uResolution * 0.5;

  // Torch: threads within ~160 CSS px of the cursor catch the light
  vec2 toPointerPx = (ndcPos - uPointerNdc) * uResolution * 0.5;
  vTorch = exp(-dot(toPointerPx, toPointerPx) / (160.0 * 160.0)) * uTorch;

  float speed = length(velData.xyz);
  float isWeft = step(0.5, fract(aSeed * 17.31));
  vec2 weaveDir = isWeft > 0.5 ? vec2(1.0, 0.08) : vec2(0.08, 1.0);
  // At rest, threads lie along a smooth flow field (combed silk), never at random angles
  vec3 wp = posData.xyz;
  vec2 combDir = normalize(vec2(
    1.0 + 0.35 * sin(wp.y * 1.7 + wp.x * 0.6),
    0.55 * sin(wp.x * 1.3 - wp.y * 0.9) + 0.25 * cos(wp.z * 2.1)
  ));
  float moving = smoothstep(2.5, 12.0, length(screenVel));
  vec2 velDir = length(screenVel) > 0.001 ? normalize(screenVel) : combDir;
  vec2 restDir = normalize(mix(combDir, weaveDir, uWeaveAlign));
  vec2 dir = normalize(mix(restDir, velDir, moving));
  vec2 perp = vec2(-dir.y, dir.x);

  // Thread size tuned strictly in CSS pixels (DPR-independent)
  // Long fine filaments (silk), shorter crisp ones where they draw a garment contour
  float baseLen = mix(
    mix(18.0, 34.0, fract(aSeed * 7.13)),
    mix(6.5, 10.0, fract(aSeed * 7.13)),
    aIsContour
  );
  // Woven cloth: warp and weft run long, so the fabric reads as lines, not dashes
  float threadLen = (baseLen + min(speed * 16.0, 34.0)) * (1.0 + vBlur * 0.8) * (1.0 + uWeaveAlign * 1.6 * (1.0 - aIsContour));
  float threadWidth = mix(0.85, 1.05, aIsContour) + vBlur * 1.6;

  vec2 offsetCssPx = dir * (position.x * threadLen) + perp * (position.y * threadWidth);
  vec2 offsetNdc = (offsetCssPx / max(vec2(1.0), uResolution)) * 2.0 * clipPos.w;

  gl_Position = clipPos + vec4(offsetNdc, 0.0, 0.0);
}
