uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloomStrength;
uniform float uChromaticAberration;
uniform float uGrainStrength;
uniform float uTime;
uniform vec3 uGround;

varying vec2 vUv;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  // Ground colour comes from the page palette (linear)
  vec3 ground = uGround;

  vec2 centered = vUv - 0.5;
  float rDist = length(centered);
  vec2 caOffset = centered * rDist * uChromaticAberration;

  vec3 sceneCol;
  if (uChromaticAberration > 0.0001) {
    sceneCol.r = texture2D(tScene, vUv + caOffset).r;
    sceneCol.g = texture2D(tScene, vUv).g;
    sceneCol.b = texture2D(tScene, vUv - caOffset).b;
  } else {
    sceneCol = texture2D(tScene, vUv).rgb;
  }

  vec3 bloomCol = texture2D(tBloom, vUv).rgb * uBloomStrength;
  vec3 light = max(vec3(0.0), sceneCol + bloomCol);

  // Exponential tone-mapping (1 - exp(-x)) with chroma preservation so dense
  // intersections asymptote to warm silk ivory and never clip to flat white.
  float exposure = 1.95;
  vec3 expMapped = vec3(1.0) - exp(-light * exposure);
  float peak = max(max(light.r, light.g), max(light.b, 1e-4));
  float peakMapped = 1.0 - exp(-peak * exposure);
  vec3 chromaPreserved = (light / peak) * peakMapped;
  vec3 silkLight = mix(expMapped, chromaPreserved, 0.65) * 0.94;
  vec3 mapped = ground + silkLight * (vec3(1.0) - ground);

  // Subtle vignette preserving the ground colour at the edges
  float vig = smoothstep(0.95, 0.28, rDist);
  mapped = mix(ground * 0.92, mapped, 0.35 + 0.65 * vig);

  // Fine cinema film grain (High tier)
  if (uGrainStrength > 0.0001) {
    float g = (hash12(vUv * 900.0 + fract(uTime * 13.37)) - 0.5) * uGrainStrength;
    mapped += g;
  }

  gl_FragColor = vec4(clamp(mapped, 0.0, 1.0), 1.0);
}
