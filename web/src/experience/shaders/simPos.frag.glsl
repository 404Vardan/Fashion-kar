uniform float uDt;

void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 posData = texture2D(texturePosition, uv);
  vec4 velData = texture2D(textureVelocity, uv);
  vec3 nextPos = posData.xyz + velData.xyz * uDt;
  gl_FragColor = vec4(nextPos, posData.w);
}
