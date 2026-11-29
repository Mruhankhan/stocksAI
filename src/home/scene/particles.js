export const particleVertex = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uConverge;
  attribute vec3 aOrigin;
  attribute vec3 aTarget;
  attribute float aSeed;
  attribute float aSize;
  varying float vAlpha;
  varying float vHeat;

  void main() {
    float emergence = smoothstep(0.07 + aSeed * 0.1, 0.34 + aSeed * 0.08, uProgress);
    vec3 expanded = position;
    float angle = uProgress * (1.5 + aSeed * 1.8);
    float c = cos(angle);
    float s = sin(angle);
    expanded.xz = mat2(c, -s, s, c) * expanded.xz;
    expanded += vec3(
      sin(uTime * 0.22 + aSeed * 38.0),
      cos(uTime * 0.16 + aSeed * 29.0),
      sin(uTime * 0.18 + aSeed * 19.0)
    ) * (0.06 + aSeed * 0.12);
    vec3 neural = mix(expanded, aTarget, uConverge);
    vec3 transformed = mix(aOrigin, neural, emergence);
    transformed.z -= uProgress * 3.0;
    vec4 viewPosition = modelViewMatrix * vec4(transformed, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = min(9.0, aSize * uPixelRatio * (32.0 / max(1.0, -viewPosition.z)));
    vAlpha = emergence * (0.22 + aSeed * 0.65);
    vHeat = aSeed;
  }
`;

export const particleFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uHotColor;
  varying float vAlpha;
  varying float vHeat;

  void main() {
    float distanceFromCenter = length(gl_PointCoord - vec2(0.5));
    if (distanceFromCenter > 0.5) discard;
    float glow = pow(1.0 - distanceFromCenter * 2.0, 2.0);
    vec3 color = mix(uColor, uHotColor, vHeat * 0.5);
    gl_FragColor = vec4(color * (0.65 + glow * 1.4), glow * vAlpha);
  }
`;
