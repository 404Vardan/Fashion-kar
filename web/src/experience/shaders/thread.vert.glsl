attribute vec2 aUvRef;
attribute float aSeed;

uniform sampler2D uPositionTex;
uniform sampler2D uVelocityTex;
uniform sampler2D uTargetATex;
uniform sampler2D uTargetBTex;
uniform float uMorphT;
uniform float uWeaveAlign;
uniform float uFocusDist;
uniform float uDofStrength;
uniform float uDpr;
uniform vec2 uResolution;

varying vec2 vQuadUv;
varying float vSeed;
varying float vRole;
varying float vFlash;
varying float vBlur;
varying float vDepth;
varying vec2 vFabricUv;

void main() {
  vQuadUv = uv;
  vSeed = aSeed;

  vec4 posData = texture2D(uPositionTex, aUvRef);
  vec4 velData = texture2D(uVelocityTex, aUvRef);
  vec4 tA = texture2D(uTargetATex, aUvRef);
  vec4 tB = texture2D(uTargetBTex, aUvRef);

  vRole = mix(tA.w, tB.w, uMorphT);
  vFlash = velData.w;
  vFabricUv = aUvRef;

  vec4 mvPosition = modelViewMatrix * vec4(posData.xyz, 1.0);
  float dist = max(0.5, -mvPosition.z);
  vDepth = dist;

  // Depth-of-field softening for close cloth in Act 2
  float coc = abs(dist - uFocusDist) * uDofStrength;
  vBlur = clamp(coc, 0.0, 1.0);

  vec4 clipPos = projectionMatrix * mvPosition;
  vec4 mvNext = modelViewMatrix * vec4(posData.xyz + velData.xyz * 0.045, 1.0);
  vec4 clipNext = projectionMatrix * mvNext;

  vec2 ndcPos = clipPos.xy / max(0.0001, clipPos.w);
  vec2 ndcNext = clipNext.xy / max(0.0001, clipNext.w);
  vec2 screenVel = (ndcNext - ndcPos) * uResolution * 0.5;

  float speed = length(velData.xyz);
  // Orthogonal warp/weft thread direction when woven cloth settles
  float isWeft = step(0.5, fract(aSeed * 17.31));
  vec2 weaveDir = isWeft > 0.5 ? vec2(1.0, 0.08) : vec2(0.08, 1.0);
  vec2 velDir = length(screenVel) > 0.02 ? normalize(screenVel) : weaveDir;
  vec2 dir = normalize(mix(velDir, weaveDir, uWeaveAlign));
  vec2 perp = vec2(-dir.y, dir.x);

  // Thread length scales with velocity; width widens softly when out of focus
  float baseLen = mix(6.5, 11.0, fract(aSeed * 7.13));
  float threadLen = (baseLen + min(speed * 14.0, 26.0)) * uDpr * (1.0 + vBlur * 1.4);
  float threadWidth = (1.15 + vBlur * 3.4) * uDpr;

  // position.xy holds quad corners (-0.5..0.5)
  vec2 offsetPx = dir * (position.x * threadLen) + perp * (position.y * threadWidth);
  vec2 offsetNdc = (offsetPx / max(vec2(1.0), uResolution)) * 2.0 * clipPos.w;

  gl_Position = clipPos + vec4(offsetNdc, 0.0, 0.0);
}
