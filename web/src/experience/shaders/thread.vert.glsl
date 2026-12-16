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

varying vec2 vQuadUv;
varying float vSeed;
varying float vRole;
varying float vFlash;
varying float vBlur;
varying float vContour;
varying vec2 vFabricUv;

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

  float speed = length(velData.xyz);
  float isWeft = step(0.5, fract(aSeed * 17.31));
  vec2 weaveDir = isWeft > 0.5 ? vec2(1.0, 0.08) : vec2(0.08, 1.0);
  vec2 velDir = length(screenVel) > 0.02 ? normalize(screenVel) : weaveDir;
  vec2 dir = normalize(mix(velDir, weaveDir, uWeaveAlign));
  vec2 perp = vec2(-dir.y, dir.x);

  // Thread size tuned strictly in CSS pixels (DPR-independent)
  float baseLen = mix(
    mix(5.5, 8.5, fract(aSeed * 7.13)),
    mix(4.5, 7.0, fract(aSeed * 7.13)),
    aIsContour
  );
  float threadLen = (baseLen + min(speed * 11.0, 20.0)) * (1.0 + vBlur * 1.15);
  float threadWidth = mix(1.0, 1.15, aIsContour) + vBlur * 2.1;

  vec2 offsetCssPx = dir * (position.x * threadLen) + perp * (position.y * threadWidth);
  vec2 offsetNdc = (offsetCssPx / max(vec2(1.0), uResolution)) * 2.0 * clipPos.w;

  gl_Position = clipPos + vec4(offsetNdc, 0.0, 0.0);
}
