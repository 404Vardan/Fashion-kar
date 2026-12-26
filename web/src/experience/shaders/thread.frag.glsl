uniform float uIkatMix;
uniform float uTurmericMix;
uniform float uVermilionMix;
uniform float uAlphaScale;
uniform float uTime;
uniform float uWeaveAlign;
uniform vec3 uSilk;
uniform vec3 uZari;
uniform vec3 uSindoor;

varying vec2 vQuadUv;
varying float vSeed;
varying float vRole;
varying float vFlash;
varying float vBlur;
varying float vContour;
varying vec2 vFabricUv;
varying float vTorch;

void main() {
  // A silk filament: bright at the head, fading along the tail, soft across its width
  float x = vQuadUv.x;
  float taper = smoothstep(0.0, 0.8, x) * (1.0 - smoothstep(0.9, 1.0, x));
  float across = 1.0 - smoothstep(0.0, 0.5, abs(vQuadUv.y - 0.5));
  across *= across;
  float filament = taper * across;
  if (filament < 0.01) discard;

  // Palette comes from the page (uniforms); most threads are silk, a few are zari
  float zariThread = step(0.94, fract(vSeed * 41.3));
  vec3 col = uSilk * mix(0.8 + 0.24 * fract(vSeed * 13.7), 0.92, uWeaveAlign);

  // Woven cloth: a broad satin sheen drifts across the fabric instead of sparkle
  float sheen = 0.5 + 0.5 * sin(vFabricUv.x * 5.0 - vFabricUv.y * 3.0 + uTime * 0.6);
  col *= mix(1.0, 0.7 + 0.6 * sheen * sheen, uWeaveAlign);
  col = mix(col, uZari * 1.1, zariThread * 0.8);

  // Ikat: a soft dyed band running through the cloth (no dots)
  float band = smoothstep(0.3, 0.7, sin(vFabricUv.y * 18.8495 + vFabricUv.x * 3.0) * 0.5 + 0.5);
  col = mix(col, uZari * 1.05, band * uIkatMix * 0.5);

  // Indian-textile border / saree pallu highlight (role in [0.78, 0.92])
  float indianAccent = smoothstep(0.76, 0.84, vRole) * (1.0 - smoothstep(0.90, 0.96, vRole));
  col = mix(col, uZari * 1.15, clamp(indianAccent * uTurmericMix, 0.0, 1.0));

  // Act 4 match found pulse (matched slots role in [0.05, 0.58]; missing >= 0.65)
  float isMatchedSlot = step(0.05, vRole) * (1.0 - step(0.60, vRole));
  float isMissingSlot = step(0.62, vRole) * (1.0 - step(0.75, vRole));
  float pulse = clamp(vFlash * 1.1 + uVermilionMix * isMatchedSlot * 0.85, 0.0, 1.0);
  col = mix(col, uSindoor * 1.2, pulse);

  // Per-tier normalised alpha; longer filaments carry less alpha per pixel
  float shimmer = mix(0.9 + 0.1 * sin(uTime * 1.8 + vSeed * 40.0), 1.0, uWeaveAlign);
  float structureWeight = mix(0.34, mix(1.6, 0.5, uWeaveAlign), vContour);
  float alpha = filament * shimmer * uAlphaScale * structureWeight * (0.62 / (1.0 + vBlur * 1.6));
  alpha *= mix(1.0, 0.25, isMissingSlot * uVermilionMix);

  // Torch: near the cursor threads turn zari and brighten
  col = mix(col, uZari * 1.35, vTorch * 0.75);
  alpha *= 1.0 + vTorch * 1.4;

  gl_FragColor = vec4(col * alpha, alpha);
}
