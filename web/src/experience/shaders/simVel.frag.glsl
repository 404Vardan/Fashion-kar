uniform sampler2D uTargetA;
uniform sampler2D uTargetB;
uniform float uMorphT;
uniform float uTime;
uniform float uDt;
uniform float uNoiseAmp;
uniform float uClothWave;
uniform float uFigureYaw;
uniform float uScanY;
uniform float uSnapImpulse;
uniform vec3 uPointer;
uniform float uPointerStrength;

$CURL_NOISE$

mat2 rot2(float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c);
}

void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 posData = texture2D(texturePosition, uv);
  vec4 velData = texture2D(textureVelocity, uv);
  vec4 tA = texture2D(uTargetA, uv);
  vec4 tB = texture2D(uTargetB, uv);

  vec3 target = mix(tA.xyz, tB.xyz, uMorphT);
  float role = mix(tA.w, tB.w, uMorphT);

  // Act 2 hanging cloth gentle silk ripple
  if (uClothWave > 0.001) {
    float ripple = sin(target.x * 2.4 + uTime * 1.15) * cos(target.y * 1.8 - uTime * 0.75);
    target.z += ripple * 0.16 * uClothWave * smoothstep(1.3, -1.2, target.y);
  }

  // Act 5 slow abstract twin figure turn
  if (abs(uFigureYaw) > 0.0001) {
    target.xz = rot2(uFigureYaw) * target.xz;
  }

  // Overdamped spring toward target: slow and heavy like silk, zero bounce
  vec3 toTarget = target - posData.xyz;
  float stiffness = mix(4.8, 12.5, uSnapImpulse);
  float damping = mix(4.6, 8.2, uSnapImpulse);

  vec3 force = toTarget * stiffness;

  // Divergence-free curl turbulence
  vec3 curl = curlNoise(posData.xyz * 0.65 + vec3(0.0, uTime * 0.12, uTime * 0.08));
  force += curl * uNoiseAmp;

  // Act 4 sharp match snap impulse as scan line crosses matched garment slots (role < 0.6)
  float matchMask = step(0.05, role) * (1.0 - step(0.60, role));
  float scanDelta = abs(posData.y - uScanY);
  float flash = smoothstep(0.32, 0.0, scanDelta) * matchMask * uSnapImpulse;
  force += toTarget * (flash * 14.0);

  // Pointer: threads part around the cursor and swirl past it like silk in a breeze
  if (uPointerStrength > 0.001) {
    vec2 away = posData.xy - uPointer.xy;
    float dist2 = dot(away, away);
    float influence = exp(-dist2 / 0.12) * uPointerStrength;
    vec2 dir = away / max(sqrt(dist2), 1e-3);
    vec2 swirl = vec2(-dir.y, dir.x);
    force.xy += (dir * 9.0 + swirl * 4.5) * influence;
    force.z += 2.0 * influence;
  }

  vec3 vel = velData.xyz + (force - velData.xyz * damping) * uDt;
  float nextFlash = max(velData.w * exp(-uDt * 2.5), flash);

  gl_FragColor = vec4(vel, clamp(nextFlash, 0.0, 1.0));
}
