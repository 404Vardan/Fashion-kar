uniform float uIkatMix;
uniform float uTurmericMix;
uniform float uVermilionMix;
uniform float uAlphaScale;
uniform float uTime;

varying vec2 vQuadUv;
varying float vSeed;
varying float vRole;
varying float vFlash;
varying float vBlur;
varying float vContour;
varying vec2 vFabricUv;

void main() {
  // Tapered silk filament profile across quad
  float along = 1.0 - smoothstep(0.18, 0.5, abs(vQuadUv.x - 0.5));
  float across = 1.0 - smoothstep(0.08, 0.5, abs(vQuadUv.y - 0.5));
  float filament = along * across;
  if (filament < 0.01) discard;

  // Palette: ivory silk #F2EBDD, turmeric #D9A441, vermilion #E4472B
  vec3 ivory = vec3(0.949, 0.922, 0.867);
  vec3 turmeric = vec3(0.851, 0.643, 0.255);
  vec3 vermilion = vec3(0.894, 0.278, 0.169);

  vec3 col = ivory * (0.78 + 0.28 * fract(vSeed * 13.7));

  // Subtle ikat / bandhani resist-dot motif inside the woven fabric shader
  vec2 ikatCell = fract(vFabricUv * vec2(18.0, 24.0)) - 0.5;
  float ikatDot = smoothstep(0.22, 0.06, length(ikatCell));
  float ikatBand = smoothstep(0.15, 0.85, sin(vFabricUv.y * 18.8495) * 0.5 + 0.5);
  float ikatMask = ikatDot * ikatBand * uIkatMix;

  // Indian-textile border / saree pallu turmeric highlight (role in [0.78, 0.92])
  float indianAccent = smoothstep(0.76, 0.84, vRole) * (1.0 - smoothstep(0.90, 0.96, vRole));
  col = mix(col, turmeric * 1.15, clamp(ikatMask * 0.85 + indianAccent * uTurmericMix, 0.0, 1.0));

  // Act 4 match found vermilion pulse (matched slots role in [0.05, 0.58]; missing >= 0.65)
  float isMatchedSlot = step(0.05, vRole) * (1.0 - step(0.60, vRole));
  float isMissingSlot = step(0.62, vRole) * (1.0 - step(0.75, vRole));
  float vermilionPulse = clamp(vFlash * 1.1 + uVermilionMix * isMatchedSlot * 0.85, 0.0, 1.0);
  col = mix(col, vermilion * 1.2, vermilionPulse);

  // Per-tier normalised alpha + crisp contour weighting
  float shimmer = 0.92 + 0.08 * sin(uTime * 1.8 + vSeed * 40.0);
  float structureWeight = mix(0.55, 1.85, vContour);
  float alpha = filament * shimmer * uAlphaScale * structureWeight * (0.68 / (1.0 + vBlur * 1.6));
  alpha *= mix(1.0, 0.25, isMissingSlot * uVermilionMix);

  gl_FragColor = vec4(col * alpha, alpha);
}
