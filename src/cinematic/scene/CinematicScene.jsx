import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { particleFragment, particleVertex } from './particles.js';
import { sampleCamera, seededRandom, smoothRange } from './sceneMath.js';

function createStarGeometry() {
  const shape = new THREE.Shape();
  for (let index = 0; index < 10; index += 1) {
    const angle = index * Math.PI / 5 + Math.PI / 2;
    const radius = index % 2 === 0 ? 1.55 : 0.73;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.32,
    bevelEnabled: true,
    bevelSegments: 6,
    steps: 1,
    bevelSize: 0.115,
    bevelThickness: 0.09,
    curveSegments: 32,
  });
  geometry.center();
  geometry.computeVertexNormals();
  return geometry;
}

function ChromeStar({ sceneRef, reducedMotion }) {
  const group = useRef();
  const geometry = useMemo(createStarGeometry, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(({ clock }, delta) => {
    if (!group.current) return;
    const progress = reducedMotion ? 0.95 : sceneRef.current;
    const settle = smoothRange(progress, 0.57, 0.88);
    const targetZ = -14 * settle;
    group.current.position.z = targetZ;
    group.current.position.y = Math.sin(clock.elapsedTime * 0.42) * (reducedMotion ? 0 : 0.07);
    group.current.rotation.y = -0.32 + (reducedMotion ? 0 : clock.elapsedTime * 0.085) + progress * 0.65;
    group.current.rotation.x = -0.08 + Math.sin(progress * Math.PI) * 0.22;
    const scale = 1 + smoothRange(progress, 0.66, 0.88) * 0.15;
    group.current.scale.setScalar(scale);
  });
  return <group ref={group}>
    <mesh geometry={geometry} rotation={[0.06, 0, -0.08]}>
      <meshPhysicalMaterial color="#d8d3df" metalness={1} roughness={0.14} clearcoat={1} clearcoatRoughness={0.09} envMapIntensity={2.3} />
    </mesh>
    <mesh geometry={geometry} scale={1.008}>
      <meshBasicMaterial color="#e8dbff" transparent opacity={0.065} side={THREE.BackSide} />
    </mesh>
  </group>;
}

function ParticleField({ sceneRef, reducedMotion }) {
  const count = 5200;
  const { positions, origins, targets, seeds, sizes } = useMemo(() => {
    const random = seededRandom(153);
    const positions = new Float32Array(count * 3);
    const origins = new Float32Array(count * 3);
    const targets = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let index = 0; index < count; index += 1) {
      const angle = random() * Math.PI * 2;
      const radius = 1.4 + Math.pow(random(), 0.62) * 6.5;
      positions.set([Math.cos(angle) * radius, (random() - 0.5) * 7, -random() * 22 + 3], index * 3);
      origins.set([(random() - 0.5) * 0.4, (random() - 0.5) * 0.4, (random() - 0.5) * 0.4], index * 3);
      const phi = Math.acos(2 * random() - 1);
      const neuralRadius = 2.6 + random() * 0.8;
      targets.set([
        Math.sin(phi) * Math.cos(angle * 3) * neuralRadius,
        Math.cos(phi) * neuralRadius * 0.75,
        -14 + Math.sin(phi) * Math.sin(angle * 3) * neuralRadius,
      ], index * 3);
      seeds[index] = random();
      sizes[index] = 1.25 + Math.pow(random(), 2) * 4.5;
    }
    return { positions, origins, targets, seeds, sizes };
  }, []);
  const uniforms = useMemo(() => ({
    uProgress: { value: reducedMotion ? 0.95 : 0 },
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio, 1.5) },
    uConverge: { value: reducedMotion ? 0.7 : 0 },
    uColor: { value: new THREE.Color('#9b58f5') },
    uHotColor: { value: new THREE.Color('#d2b6ff') },
  }), []);
  useFrame(({ clock }) => {
    const progress = reducedMotion ? 0.95 : sceneRef.current;
    uniforms.uProgress.value = progress;
    uniforms.uConverge.value = reducedMotion ? 0.65 : smoothRange(progress, 0.6, 0.89);
    if (!reducedMotion) uniforms.uTime.value = clock.elapsedTime;
  });
  return <points frustumCulled={false}>
    <bufferGeometry>
      <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      <bufferAttribute attach="attributes-aOrigin" args={[origins, 3]} />
      <bufferAttribute attach="attributes-aTarget" args={[targets, 3]} />
      <bufferAttribute attach="attributes-aSeed" args={[seeds, 1]} />
      <bufferAttribute attach="attributes-aSize" args={[sizes, 1]} />
    </bufferGeometry>
    <shaderMaterial vertexShader={particleVertex} fragmentShader={particleFragment} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
  </points>;
}

function NeuralLattice({ sceneRef, reducedMotion }) {
  const group = useRef();
  const material = useRef();
  const geometry = useMemo(() => {
    const random = seededRandom(915);
    const nodes = Array.from({ length: 52 }, () => new THREE.Vector3((random() - 0.5) * 13, (random() - 0.5) * 7, -3 - random() * 15));
    const points = [];
    for (let first = 0; first < nodes.length; first += 1) {
      const closest = nodes.map((node, index) => ({ index, distance: nodes[first].distanceTo(node) })).filter(item => item.index !== first).sort((a, b) => a.distance - b.distance).slice(0, 2);
      for (const { index } of closest) {
        if (index > first) points.push(nodes[first], nodes[index]);
      }
    }
    return new THREE.BufferGeometry().setFromPoints(points);
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    const progress = reducedMotion ? 0.8 : sceneRef.current;
    material.current.opacity = smoothRange(progress, 0.28, 0.48) * (1 - smoothRange(progress, 0.74, 0.92)) * 0.25;
    if (group.current) group.current.rotation.z = reducedMotion ? 0 : progress * 0.12;
  });
  return <group ref={group}>
    <lineSegments geometry={geometry}>
      <lineBasicMaterial ref={material} color="#ae78f3" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
    </lineSegments>
  </group>;
}

function IntelligenceOrbit({ sceneRef, reducedMotion }) {
  const group = useRef();
  const materials = useRef([]);
  useFrame(({ clock }) => {
    const progress = reducedMotion ? 0.8 : sceneRef.current;
    materials.current.forEach(material => {
      if (material) material.opacity = smoothRange(progress, 0.6, 0.89) * 0.48;
    });
    if (group.current && !reducedMotion) {
      group.current.rotation.z = clock.elapsedTime * 0.035;
      group.current.rotation.y = progress * 0.2;
    }
  });
  return <group ref={group} position={[0, 0, -14]} rotation={[0.3, 0, 0.24]}>
    {[2.4, 2.9, 3.4].map((radius, index) => <mesh key={radius} rotation={[index * 0.42, index * 0.65, index * 0.5]}>
      <torusGeometry args={[radius, 0.006, 3, 128]} />
      <meshBasicMaterial ref={material => { materials.current[index] = material; }} color="#b986ff" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>)}
  </group>;
}

function StudioEnvironment() {
  return <Environment resolution={256} frames={1}>
    <color attach="background" args={['#090610']} />
    <Lightformer form="rect" intensity={7} color="#ede7ff" position={[-4, 3, 4]} scale={[3, 7, 1]} target={[0, 0, 0]} />
    <Lightformer form="rect" intensity={6} color="#8e3fff" position={[4, 1, 3]} scale={[2, 6, 1]} target={[0, 0, 0]} />
    <Lightformer form="rect" intensity={4} color="#f7f4ff" position={[0, -4, 1]} scale={[5, 1, 1]} target={[0, 0, 0]} />
    <Lightformer form="rect" intensity={3} color="#492074" position={[0, 4, -4]} scale={[7, 2, 1]} target={[0, 0, 0]} />
  </Environment>;
}

function Scene({ sceneRef, reducedMotion }) {
  const { camera, gl, size } = useThree();
  const target = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    if (reducedMotion) {
      camera.position.set(0, 0.1, -7.1);
      target.set(0, 0, -14);
    } else {
      const frame = sampleCamera(sceneRef.current);
      camera.position.set(...frame.position);
      target.set(...frame.target);
    }
    camera.lookAt(target);
  }, [reducedMotion]);
  useFrame((_, delta) => {
    const mobile = size.width / size.height < 0.85;
    if (reducedMotion) {
      camera.position.set(0, 0.1, mobile ? -2.8 : -7.1);
      target.set(0, 0, -14);
    } else {
      const frame = sampleCamera(sceneRef.current);
      camera.position.x = THREE.MathUtils.damp(camera.position.x, frame.position[0], 5, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, frame.position[1], 5, delta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, frame.position[2] + (mobile ? 4.5 : 0), 5, delta);
      target.set(...frame.target);
    }
    camera.lookAt(target);
  });
  useEffect(() => {
    gl.setClearColor('#030205', 1);
    gl.domElement.dataset.renderReady = 'true';
  }, [gl, size.width, size.height]);
  return <>
    <ambientLight intensity={0.13} />
    <pointLight position={[3, 2, 2]} color="#9442ee" intensity={28} distance={14} decay={2} />
    <pointLight position={[-3, -1, -12]} color="#6f31d4" intensity={38} distance={13} decay={2} />
    <StudioEnvironment />
    <ChromeStar sceneRef={sceneRef} reducedMotion={reducedMotion} />
    <ParticleField sceneRef={sceneRef} reducedMotion={reducedMotion} />
    <NeuralLattice sceneRef={sceneRef} reducedMotion={reducedMotion} />
    <IntelligenceOrbit sceneRef={sceneRef} reducedMotion={reducedMotion} />
    {!reducedMotion && <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom mipmapBlur luminanceThreshold={1.05} luminanceSmoothing={0.24} intensity={0.68} radius={0.6} resolutionScale={0.75} />
    </EffectComposer>}
  </>;
}

export default function CinematicScene({ sceneRef, reducedMotion, onReady, onError }) {
  return <Canvas
    className="cinematic-canvas"
    camera={{ fov: 43, near: 0.08, far: 75, position: [0, 0.2, 8.8] }}
    dpr={[1, 1.5]}
    gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false }}
    onCreated={() => onReady?.()}
    fallback={<div className="fallback-scene">Your browser cannot render the 3D scene. Explore StocksAI below.</div>}
    onError={onError}
  >
    <Scene sceneRef={sceneRef} reducedMotion={reducedMotion} />
  </Canvas>;
}
