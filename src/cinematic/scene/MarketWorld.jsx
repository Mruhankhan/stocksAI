import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { seededRandom, smoothRange } from './sceneMath.js';

const blue = '#528aff';
const violet = '#9c7dff';
const ice = '#c1e3ff';

function PriceTrajectories({ story, motion }) {
  const group = useRef();
  const geometries = useMemo(() => Array.from({ length: 9 }, (_, line) => {
    const points = Array.from({ length: 160 }, (_, index) => {
      const z = 7 - index * 0.18;
      const y = Math.sin(index * 0.092 + line * 0.46) * (0.7 + line * 0.035) + Math.sin(index * 0.23 + line) * 0.23 + line * 0.21 - 1.2;
      return new THREE.Vector3(Math.sin(index * 0.018 + line * 0.35) * 4.6 + line * 0.34 - 2.1, y, z);
    });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 220, line % 3 === 0 ? 0.021 : 0.008, 4, false);
  }), []);
  useEffect(() => () => geometries.forEach(geometry => geometry.dispose()), [geometries]);
  useFrame(({ clock }) => {
    if (!group.current) return;
    group.current.rotation.z = -0.16 + story.current * 0.19;
    group.current.position.y = Math.sin(clock.elapsedTime * 0.16) * (motion ? 0.06 : 0);
  });
  return <group ref={group}>{geometries.map((geometry, index) => <mesh key={index} geometry={geometry}>
    <meshBasicMaterial color={index % 3 === 0 ? ice : index % 2 ? blue : violet} transparent opacity={index % 3 === 0 ? 0.7 : 0.3} depthWrite={false} />
  </mesh>)}</group>;
}

function CandleArchitecture({ story, motion }) {
  const bodies = useRef();
  const wicks = useRef();
  const group = useRef();
  const count = 96;
  const candles = useMemo(() => {
    const random = seededRandom(217);
    let price = 0;
    return Array.from({ length: count }, (_, index) => {
      const open = price;
      price = Math.sin(index * 0.14) * 0.7 + Math.sin(index * 0.39) * 0.18 + index * 0.011;
      return { open, close: price, height: 0.09 + random() * 0.23, x: (index % 16 - 7.5) * 0.57, z: 1 - Math.floor(index / 16) * 3.7 };
    });
  }, []);
  useEffect(() => {
    const transform = new THREE.Object3D();
    const color = new THREE.Color();
    candles.forEach((candle, index) => {
      const height = Math.abs(candle.close - candle.open) + 0.12;
      transform.position.set(candle.x, (candle.open + candle.close) / 2, candle.z);
      transform.scale.set(0.16, height, 0.16);
      transform.updateMatrix();
      bodies.current.setMatrixAt(index, transform.matrix);
      bodies.current.setColorAt(index, color.set(candle.close >= candle.open ? blue : violet));
      transform.scale.set(0.018, height + candle.height, 0.018);
      transform.updateMatrix();
      wicks.current.setMatrixAt(index, transform.matrix);
    });
    bodies.current.instanceMatrix.needsUpdate = true;
    bodies.current.instanceColor.needsUpdate = true;
    wicks.current.instanceMatrix.needsUpdate = true;
  }, [candles]);
  useFrame(() => {
    if (!group.current) return;
    group.current.position.z = story.current * 6;
    group.current.rotation.y = -0.18 + story.current * 0.28;
    group.current.position.x = motion ? 1.5 - smoothRange(story.current, 0.04, 0.35) * 1.3 : 0;
  });
  return <group ref={group}>
    <instancedMesh ref={bodies} args={[null, null, count]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshPhysicalMaterial color="#91bfff" metalness={0.5} roughness={0.19} transparent opacity={0.76} emissive="#2352b8" emissiveIntensity={0.34} />
    </instancedMesh>
    <instancedMesh ref={wicks} args={[null, null, count]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color="#8bb9f6" transparent opacity={0.7} />
    </instancedMesh>
  </group>;
}

function QuantitativeSurface({ story, motion, optimization = false }) {
  const material = useRef();
  const mesh = useRef();
  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uColor: { value: new THREE.Color(optimization ? violet : blue) },
  }), [optimization]);
  useFrame(({ clock }) => {
    uniforms.uTime.value = motion ? clock.elapsedTime * 0.16 : 0;
    uniforms.uProgress.value = story.current;
    if (mesh.current) mesh.current.rotation.z = -0.08 + story.current * 0.1;
  });
  return <mesh ref={mesh} position={optimization ? [0.6, -1.9, -14] : [1.5, -2.4, -6]} rotation={[-1.05, 0.13, -0.08]}>
    <planeGeometry args={[19, 24, 100, 100]} />
    <shaderMaterial uniforms={uniforms} transparent side={THREE.DoubleSide} depthWrite={false}
      vertexShader={/* glsl */ `
        uniform float uTime;
        uniform float uProgress;
        varying vec2 vUv;
        varying float vHeight;
        void main() {
          vUv = uv;
          vec3 p = position;
          float ridge = sin(p.x * 0.8 + uTime) * 0.46 + cos(p.y * 0.64 - uTime * 0.5) * 0.35;
          float peak = exp(-pow((p.x - 2.0) * 0.45, 2.0) - pow((p.y + 1.0) * 0.23, 2.0));
          p.z = ridge + peak * (1.5 + uProgress * 2.0);
          vHeight = p.z;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `}
      fragmentShader={/* glsl */ `
        uniform vec3 uColor;
        varying vec2 vUv;
        varying float vHeight;
        void main() {
          vec2 coord = vUv * vec2(44.0, 58.0);
          vec2 grid = abs(fract(coord - 0.5) - 0.5) / fwidth(coord);
          float line = 1.0 - min(min(grid.x, grid.y), 1.0);
          float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(0.0, 0.16, 1.0 - vUv.x) * smoothstep(0.0, 0.15, vUv.y) * smoothstep(0.0, 0.15, 1.0 - vUv.y);
          float light = 0.42 + max(vHeight, 0.0) * 0.25;
          gl_FragColor = vec4(uColor * light, (line * 0.33 + 0.035) * edge);
        }
      `}
    />
  </mesh>;
}

function DataDust({ motion }) {
  const points = useRef();
  const positions = useMemo(() => {
    const random = seededRandom(981);
    return new Float32Array(Array.from({ length: 1050 }, () => (random() - 0.5) * 23));
  }, []);
  useFrame(({ clock }) => {
    if (points.current && motion) points.current.rotation.y = Math.sin(clock.elapsedTime * 0.045) * 0.045;
  });
  return <points ref={points} position={[0, 0, -7]}>
    <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
    <pointsMaterial color="#a9caff" size={0.018} transparent opacity={0.52} sizeAttenuation depthWrite={false} />
  </points>;
}

function Observatory({ story, motion }) {
  const rings = useRef();
  useFrame(() => {
    if (rings.current) rings.current.rotation.z = 0.26 + story.current * 0.21;
  });
  return <group ref={rings} position={[2.5, 0, -2.5]} rotation={[0.3, 0.5, 0.26]}>
    {[3.1, 3.9, 4.8].map((radius, index) => <mesh key={radius}>
      <torusGeometry args={[radius, 0.009, 3, 160]} />
      <meshBasicMaterial color={index === 1 ? violet : blue} transparent opacity={0.15 - index * 0.03} depthWrite={false} />
    </mesh>)}
  </group>;
}

function OpticalInstrument({ story, motion }) {
  const group = useRef();
  useFrame(({ clock }) => {
    if (!group.current) return;
    group.current.rotation.y = -0.28 + story.current * 0.62 + (motion ? Math.sin(clock.elapsedTime * 0.13) * 0.025 : 0);
    group.current.position.y = Math.sin(clock.elapsedTime * 0.22) * (motion ? 0.07 : 0);
    const visibility = 1 - smoothRange(story.current, 0.08, 0.29);
    group.current.scale.setScalar(0.7 + visibility * 0.3);
  });
  return <group ref={group} position={[3.3, 0.1, 1]} rotation={[0.15, -0.28, -0.23]}>
    <mesh>
      <torusGeometry args={[2.3, 0.17, 24, 160]} />
      <meshPhysicalMaterial color="#91bfff" metalness={0.85} roughness={0.16} clearcoat={1} envMapIntensity={2} />
    </mesh>
    <mesh rotation={[0.15, 0.1, 0]}>
      <torusGeometry args={[1.93, 0.035, 12, 140]} />
      <meshBasicMaterial color="#aacfff" transparent opacity={0.58} />
    </mesh>
    <mesh position={[0, 0, -0.06]}>
      <circleGeometry args={[2.15, 96]} />
      <meshPhysicalMaterial color="#0a1d49" metalness={0.35} roughness={0.1} transparent opacity={0.32} side={THREE.DoubleSide} />
    </mesh>
    {Array.from({ length: 48 }, (_, index) => <mesh key={index} rotation={[0, 0, index / 48 * Math.PI * 2]} position={[0, 2.1, 0.05]}>
      <boxGeometry args={[0.012, index % 4 === 0 ? 0.15 : 0.065, 0.018]} />
      <meshBasicMaterial color="#91bfff" transparent opacity={0.55} />
    </mesh>)}
  </group>;
}

function World({ story, motion, onReady }) {
  const { camera, gl, size } = useThree();
  const target = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    gl.setClearColor('#03070f', 1);
    gl.domElement.dataset.renderReady = 'true';
    onReady?.();
    const lost = event => {
      event.preventDefault();
      gl.domElement.dataset.contextLost = 'true';
    };
    const restored = () => { delete gl.domElement.dataset.contextLost; };
    gl.domElement.addEventListener('webglcontextlost', lost);
    gl.domElement.addEventListener('webglcontextrestored', restored);
    return () => {
      gl.domElement.removeEventListener('webglcontextlost', lost);
      gl.domElement.removeEventListener('webglcontextrestored', restored);
    };
  }, [gl, onReady]);
  useFrame((_, delta) => {
    const progress = story.current;
    const mobile = size.width / size.height < 0.85;
    const destination = {
      x: THREE.MathUtils.lerp(-0.6, 1.8, Math.sin(progress * Math.PI)),
      y: 0.4 + smoothRange(progress, 0.3, 0.7) * 1.8,
      z: 10.5 - smoothRange(progress, 0.05, 0.65) * 13 + smoothRange(progress, 0.8, 1) * 8,
    };
    camera.position.x = THREE.MathUtils.damp(camera.position.x, destination.x, 3.2, delta);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, destination.y, 3.2, delta);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, destination.z + (mobile ? 4 : 0), 3.2, delta);
    target.set(0, -0.3, -3.5 - progress * 8);
    camera.lookAt(target);
  });
  return <>
    <ambientLight intensity={0.32} />
    <directionalLight position={[4, 6, 5]} intensity={2.4} color="#d5e8ff" />
    <pointLight position={[-5, 1, 0]} intensity={36} distance={17} color="#365dff" />
    <pointLight position={[6, -2, -6]} intensity={27} distance={18} color="#9562ff" />
    <Environment resolution={128} frames={1}>
      <Lightformer form="rect" intensity={6} color="#c3daff" position={[-4, 3, 5]} scale={[4, 7, 1]} />
      <Lightformer form="rect" intensity={4} color="#526cff" position={[5, 1, 2]} scale={[2, 6, 1]} />
      <Lightformer form="rect" intensity={3} color="#aa86ff" position={[0, -4, 1]} scale={[5, 1, 1]} />
    </Environment>
    <DataDust motion={motion} />
    <PriceTrajectories story={story} motion={motion} />
    <CandleArchitecture story={story} motion={motion} />
    <QuantitativeSurface story={story} motion={motion} />
    <QuantitativeSurface story={story} motion={motion} optimization />
    <Observatory story={story} motion={motion} />
    <OpticalInstrument story={story} motion={motion} />
    {motion && <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom mipmapBlur luminanceThreshold={1.05} luminanceSmoothing={0.24} intensity={0.42} radius={0.5} resolutionScale={0.6} />
    </EffectComposer>}
  </>;
}

class SceneBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { this.props.onError?.(error); }
  render() { return this.state.failed ? <div className="world-fallback" aria-hidden="true" /> : this.props.children; }
}

export default function MarketWorld({ story, reducedMotion = false, onReady, onError }) {
  return <SceneBoundary onError={onError}><Canvas
    aria-hidden="true"
    camera={{ fov: 43, near: 0.08, far: 75, position: [-0.6, 0.4, 10.5] }}
    dpr={[1, 1.5]}
    gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false }}
    fallback={<div className="world-fallback" aria-hidden="true" />}
    onError={onError}
  >
    <World story={story} motion={!reducedMotion} onReady={onReady} />
  </Canvas></SceneBoundary>;
}
