uniform sampler2D tDiffuse;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uIsExtractPass;

varying vec2 vUv;

void main() {
  if (uIsExtractPass > 0.5) {
    vec4 c = texture2D(tDiffuse, vUv);
    float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
    float soft = smoothstep(uThreshold * 0.7, uThreshold * 1.6, luma);
    gl_FragColor = vec4(c.rgb * soft, 1.0);
    return;
  }

  // 9-tap tent blur
  vec4 sum = vec4(0.0);
  sum += texture2D(tDiffuse, vUv + uTexelSize * vec2(-1.5, -1.5)) * 0.0625;
  sum += texture2D(tDiffuse, vUv + uTexelSize * vec2( 0.0, -1.5)) * 0.125;
  sum += texture2D(tDiffuse, vUv + uTexelSize * vec2( 1.5, -1.5)) * 0.0625;
  sum += texture2D(tDiffuse, vUv + uTexelSize * vec2(-1.5,  0.0)) * 0.125;
  sum += texture2D(tDiffuse, vUv) * 0.25;
  sum += texture2D(tDiffuse, vUv + uTexelSize * vec2( 1.5,  0.0)) * 0.125;
  sum += texture2D(tDiffuse, vUv + uTexelSize * vec2(-1.5,  1.5)) * 0.0625;
  sum += texture2D(tDiffuse, vUv + uTexelSize * vec2( 0.0,  1.5)) * 0.125;
  sum += texture2D(tDiffuse, vUv + uTexelSize * vec2( 1.5,  1.5)) * 0.0625;
  gl_FragColor = sum;
}
