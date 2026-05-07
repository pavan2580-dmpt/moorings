import { useRef, useMemo, useEffect, useState, useCallback } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, PerspectiveCamera } from "@react-three/drei";
import * as THREE from "three";
import type { MooringLine, MooringPoint, EnvironmentState, ShipState } from "../types/mooring";

// ─── Sky Gradient Sphere ──────────────────────────────────────────────────────

function SkyGradient() {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 512;
    const ctx = canvas.getContext("2d")!;
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, "#b9ddf3");
    grad.addColorStop(0.28, "#98d7ee");
    grad.addColorStop(0.72, "#62c8df");
    grad.addColorStop(1, "#2fb1c7");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 512);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }, []);

  const { camera } = useThree();
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (ref.current) ref.current.position.copy(camera.position);
  });

  return (
    <mesh ref={ref} renderOrder={-1000} frustumCulled={false}>
      <sphereGeometry args={[1450, 48, 24]} />
      <meshBasicMaterial map={texture} side={THREE.BackSide} depthWrite={false} fog={false} />
    </mesh>
  );
}

// ─── Ocean (improved water shader) ───────────────────────────────────────────

const oceanVert = `
  uniform float time;
  uniform float seaState;
  uniform vec2 windDir;
  varying float vHeight;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  void main() {
    vec3 pos = position;
    float amp = 0.6 + seaState * 1.8;
    float along  = pos.x * windDir.x + pos.z * windDir.y;
    float across = -pos.x * windDir.y + pos.z * windDir.x;
    float swell  = sin(along * 0.008 + time * 0.46) * amp * 0.55;
    float second = sin((along * 0.62 + across * 0.22) * 0.012 - time * 0.36) * amp * 0.30;
    float chop   = sin(along * 0.065 + across * 0.025 + time * 2.5) * amp * 0.15;
    float fine   = sin((pos.x * 0.21 - pos.z * 0.12) + time * 4.3) * amp * 0.05;
    float cross  = sin((pos.x + pos.z) * 0.01 + time * 0.72) * amp * 0.10;
    float h = swell + second + chop + fine + cross;
    pos.y += h;
    vHeight = h / max(amp * 1.15, 0.001);
    vWorldPos = pos;
    float eps = 2.0;
    float hx = sin((pos.x + eps) * windDir.x * 0.008 + time * 0.46) * amp * 0.55 - swell;
    float hz = sin((pos.z + eps) * windDir.y * 0.008 + time * 0.46) * amp * 0.55 - swell;
    vNormal = normalize(vec3(-hx / eps, 1.0, -hz / eps));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const oceanFrag = `
  uniform float time;
  varying float vHeight;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  void main() {
    vec3 deep      = vec3(0.055, 0.565, 0.620);
    vec3 base      = vec3(0.141, 0.725, 0.792);
    vec3 shallow   = vec3(0.259, 0.816, 0.835);
    vec3 crest     = vec3(0.900, 0.980, 0.920);
    vec3 hullShade = vec3(0.137, 0.561, 0.471);

    float shade = clamp((vHeight + 1.0) * 0.5, 0.0, 1.0);

    float depthPatch = (sin(vWorldPos.x * 0.003 + vWorldPos.z * 0.005 + time * 0.05) +
                        sin(vWorldPos.x * 0.007 - vWorldPos.z * 0.004)) * 0.5;
    float shallowMix = clamp(0.18 + depthPatch * 0.11, 0.08, 0.34);

    vec3 col = mix(deep, base, shade * 0.85 + 0.15);
    col = mix(col, shallow, shallowMix);

    float hullDist = clamp(1.0 - abs((vWorldPos.z - 75.0) / 30.0), 0.0, 1.0);
    float hullX = clamp((vWorldPos.x + 130.0) / 260.0, 0.0, 1.0);
    col = mix(col, hullShade, hullDist * hullX * 0.35);

    float foam = pow(max(0.0, shade - 0.62), 2.5) * 0.50;
    float glitter = pow(max(0.0, sin(vWorldPos.x * 0.48 + vWorldPos.z * 0.18 + time * 2.8)), 12.0) * 0.12;
    col = mix(col, crest, foam + glitter * pow(shade, 1.45));

    float sunDx = (vWorldPos.x + 50.0) / 100.0;
    float sunDz = (vWorldPos.z + 20.0) / 80.0;
    float sunPatch = exp(-(sunDx*sunDx + sunDz*sunDz) * 0.7);
    float sunRipple = (0.68 + 0.32 * sin(vWorldPos.x * 0.55 + vWorldPos.z * 0.22 + time * 3.7))
                    * (0.70 + 0.30 * sin(vWorldPos.x * 1.05 - time * 4.2));
    float sunMix = clamp(sunPatch * sunRipple, 0.0, 0.74);
    col = mix(col, vec3(0.98, 1.0, 0.93), sunMix * 0.35);

    vec3 lightDir = normalize(vec3(-0.5, 0.8, -0.3));
    float spec = pow(max(0.0, dot(vNormal, lightDir)), 64.0) * 0.25;
    col += vec3(spec);

    gl_FragColor = vec4(col, 0.985);
  }
`;

function Ocean({ environment }: { environment: EnvironmentState }) {
  const uniforms = useMemo(
    () => ({
      time: { value: 0 },
      seaState: { value: 0 },
      windDir: { value: new THREE.Vector2(1, 0) },
    }),
    []
  );

  useEffect(() => {
    const e = environment;
    uniforms.seaState.value = e.windSpeed / 25;
    const rad = (e.windDirection * Math.PI) / 180;
    uniforms.windDir.value.set(Math.sin(rad), Math.cos(rad));
  }, [environment.windSpeed, environment.windDirection, uniforms]);

  useFrame(({ clock }) => {
    uniforms.time.value = clock.getElapsedTime();
  });

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.2, 100]} receiveShadow>
      <planeGeometry args={[2600, 1600, 180, 140]} />
      <shaderMaterial
        vertexShader={oceanVert}
        fragmentShader={oceanFrag}
        uniforms={uniforms}
        transparent
      />
    </mesh>
  );
}

// ─── Sun Glint on Water ──────────────────────────────────────────────────────

function SunGlint() {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d")!;
    const grad = ctx.createRadialGradient(256, 256, 8, 256, 256, 250);
    grad.addColorStop(0, "rgba(255,255,238,.92)");
    grad.addColorStop(0.16, "rgba(238,255,230,.66)");
    grad.addColorStop(0.34, "rgba(168,255,225,.30)");
    grad.addColorStop(0.62, "rgba(106,228,218,.10)");
    grad.addColorStop(1, "rgba(106,228,218,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    ctx.globalCompositeOperation = "source-atop";
    for (let i = 0; i < 180; i++) {
      const y = 105 + Math.random() * 300;
      const x = 80 + Math.random() * 350;
      ctx.strokeStyle = `rgba(255,255,245,${0.05 + Math.random() * 0.2})`;
      ctx.lineWidth = 0.7 + Math.random() * 1.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + 18, y - 4 + Math.random() * 8, x + 42, y - 4 + Math.random() * 8, x + 70, y);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }, []);

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-40, -0.9, 20]} renderOrder={7}>
      <circleGeometry args={[78, 96]} />
      <meshBasicMaterial
        map={texture}
        transparent
        opacity={0.76}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

// ─── LNG Tanker with Deck Equipment ─────────────────────────────────────────

function WinchDrum({ position, single = false }: { position: [number, number, number]; single?: boolean }) {
  const baseW = single ? 5.15 : 7.4;
  const drumCenters = single ? [0] : [-0.95, 0.95];

  return (
    <group position={position} scale={[0.64, 0.64, 0.64]}>
      {/* Base plate */}
      <mesh position={[0, -0.55, 0]} castShadow>
        <boxGeometry args={[baseW, 0.36, 3.05]} />
        <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
      </mesh>
      {/* Drums */}
      {drumCenters.map((cx, i) => (
        <group key={i}>
          <mesh position={[cx, 0.66, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.86, 0.86, 1.18, 48]} />
            <meshStandardMaterial color="#8e9088" roughness={0.86} metalness={0.22} />
          </mesh>
          {/* Flanges */}
          <mesh position={[cx - 0.68, 0.66, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[1.12, 1.12, 0.16, 42]} />
            <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
          </mesh>
          <mesh position={[cx + 0.68, 0.66, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[1.12, 1.12, 0.16, 42]} />
            <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
          </mesh>
        </group>
      ))}
      {/* Support frames */}
      {(single ? [-2.35, 0, 2.35] : [-3.55, -1.78, 0, 1.78, 3.55]).map((sx, i) => (
        <mesh key={i} position={[sx, 0.33, 0]} castShadow>
          <boxGeometry args={[0.16, 1.72, 2.62]} />
          <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
        </mesh>
      ))}
      {/* Capstan */}
      <mesh position={[single ? -3.05 : -4.25, 0.66, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.62, 1.05, 0.92, 36]} />
        <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
      </mesh>
      {/* Brake wheel */}
      <mesh position={[single ? 3.05 : 4.2, 0.66, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.78, 0.075, 8, 42]} />
        <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
      </mesh>
    </group>
  );
}

function Bitt({ position }: { position: [number, number, number] }) {
  return (
    <group position={position} scale={[0.72, 0.72, 0.72]}>
      <mesh position={[0.55, -0.36, 0]} castShadow>
        <boxGeometry args={[3.05, 0.3, 1.05]} />
        <meshStandardMaterial color="#202326" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.18, 0]} castShadow>
        <cylinderGeometry args={[0.46, 0.52, 1.18, 24]} />
        <meshStandardMaterial color="#202326" roughness={0.55} />
      </mesh>
      <mesh position={[1.1, 0.18, 0]} castShadow>
        <cylinderGeometry args={[0.46, 0.52, 1.18, 24]} />
        <meshStandardMaterial color="#202326" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.86, 0]} castShadow>
        <cylinderGeometry args={[0.6, 0.6, 0.17, 24]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      <mesh position={[1.1, 0.86, 0]} castShadow>
        <cylinderGeometry args={[0.6, 0.6, 0.17, 24]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
    </group>
  );
}

function Fairlead({ position }: { position: [number, number, number] }) {
  return (
    <group position={position} scale={[0.74, 0.74, 0.74]}>
      <mesh position={[0, -0.55, 0]} castShadow>
        <boxGeometry args={[1.95, 0.22, 0.9]} />
        <meshStandardMaterial color="#202326" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.18, 0]} castShadow>
        <torusGeometry args={[0.78, 0.18, 12, 44]} />
        <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
      </mesh>
      <mesh position={[0, 0.18, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.23, 0.23, 1.22, 24]} />
        <meshStandardMaterial color="#8e9088" roughness={0.86} metalness={0.22} />
      </mesh>
      <mesh position={[-0.82, -0.22, 0]} castShadow>
        <boxGeometry args={[0.2, 0.78, 0.18]} />
        <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
      </mesh>
      <mesh position={[0.82, -0.22, 0]} castShadow>
        <boxGeometry args={[0.2, 0.78, 0.18]} />
        <meshStandardMaterial color="#87312b" roughness={0.58} metalness={0.18} />
      </mesh>
    </group>
  );
}

function LNGCargoTransferEquipment({ side }: { side: number }) {
  const zSide = side * 7.2;
  const zEdge = side * 9.4;

  return (
    <group>
      {/* Drip tray / manifold platform */}
      <mesh position={[12, 5.62, zSide]} castShadow>
        <boxGeometry args={[46, 0.18, 3.2]} />
        <meshStandardMaterial color="#c9c8bf" roughness={0.5} metalness={0.3} />
      </mesh>
      {/* Main LNG lines */}
      {[-0.95, 0, 0.95].map((dz, i) => (
        <mesh key={i} position={[12.5, 6.22, zSide + side * dz]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.18, 0.18, 65, 16]} />
          <meshStandardMaterial color="#d5d4cb" roughness={0.42} metalness={0.22} />
        </mesh>
      ))}
      {/* Pipe supports and valves */}
      {[-12, 0, 12, 24, 36].map((x) => (
        <group key={x}>
          <mesh position={[x, 5.92, zSide]} castShadow>
            <boxGeometry args={[0.28, 0.72, 3.6]} />
            <meshStandardMaterial color="#202326" roughness={0.55} />
          </mesh>
          <mesh position={[x, 6.5, zSide + side * 0.95]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.32, 0.32, 0.24, 24]} />
            <meshStandardMaterial color="#ffc928" roughness={0.45} />
          </mesh>
        </group>
      ))}
      {/* QCDC manifold connection heads */}
      {[-12, 0, 12, 24].map((x) => (
        <group key={x}>
          <mesh position={[x, 6.34, zEdge]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.42, 0.42, 0.7, 28]} />
            <meshStandardMaterial color="#202326" roughness={0.55} />
          </mesh>
          <mesh position={[x, 6.34, zEdge + side * 0.48]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.55, 0.55, 0.16, 28]} />
            <meshStandardMaterial color="#c9c8bf" roughness={0.5} metalness={0.3} />
          </mesh>
          <mesh position={[x, 6.82, zEdge + side * 0.72]} castShadow>
            <boxGeometry args={[1.0, 0.16, 0.72]} />
            <meshStandardMaterial color="#ffc928" roughness={0.45} />
          </mesh>
        </group>
      ))}
      {/* ESD valve cabinets */}
      {[-18, 32].map((x) => (
        <group key={x}>
          <mesh position={[x, 6.42, zSide - side * 2.35]} castShadow>
            <boxGeometry args={[2.2, 1.35, 1.1]} />
            <meshStandardMaterial color="#ffc928" roughness={0.45} />
          </mesh>
          <mesh position={[x, 7.18, zSide - side * 2.35]} castShadow>
            <boxGeometry args={[1.55, 0.18, 0.85]} />
            <meshStandardMaterial color="#202326" roughness={0.55} />
          </mesh>
        </group>
      ))}
      {/* Manifold service crane */}
      <mesh position={[43, 8.0, zSide - side * 2.15]} castShadow>
        <cylinderGeometry args={[0.22, 0.22, 5.1, 18]} />
        <meshStandardMaterial color="#202326" roughness={0.55} />
      </mesh>
      {/* Vent mast */}
      <mesh position={[-23, 7.6, zSide - side * 2.2]} castShadow>
        <cylinderGeometry args={[0.13, 0.13, 3.8, 16]} />
        <meshStandardMaterial color="#202326" roughness={0.55} />
      </mesh>
      <mesh position={[-23, 9.55, zSide - side * 2.2]} castShadow>
        <boxGeometry args={[0.75, 0.18, 0.75]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
    </group>
  );
}

function LNGTanker({ positionX, gapZ, environment }: { positionX: number; gapZ: number; environment: EnvironmentState }) {
  const shipZ = 80 + gapZ;
  const shipRef = useRef<THREE.Group>(null);

  // Ship heave/roll/pitch animation
  useFrame(({ clock }) => {
    if (!shipRef.current) return;
    const t = clock.getElapsedTime();
    const seaState = environment.windSpeed / 25;
    const seaMotion = seaState * 0.075;
    shipRef.current.position.y = 2 + Math.sin(t * 1.25) * seaMotion + Math.sin(t * 2.1) * seaMotion * 0.3;
    shipRef.current.rotation.z = Math.sin(t * 0.92) * seaState * 0.003;
    shipRef.current.rotation.x = Math.cos(t * 0.78) * seaState * 0.002;
  });

  const hullShape = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-90, 23);
    s.quadraticCurveTo(-108, 18, -116, 6);
    s.quadraticCurveTo(-120, 0, -116, -6);
    s.quadraticCurveTo(-108, -18, -90, -23);
    s.lineTo(75, -23);
    s.quadraticCurveTo(100, -18, 113, -6);
    s.quadraticCurveTo(117, 0, 113, 6);
    s.quadraticCurveTo(100, 18, 75, 23);
    s.lineTo(-90, 23);
    return s;
  }, []);

  const hullGeo = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(hullShape, {
      depth: 8,
      bevelEnabled: true,
      bevelThickness: 0.75,
      bevelSize: 0.55,
      bevelSegments: 4,
    });
    g.computeVertexNormals();
    return g;
  }, [hullShape]);

  const deckGeo = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.1,
      bevelEnabled: true,
      bevelThickness: 0.16,
      bevelSize: 0.42,
      bevelSegments: 3,
    });
    g.computeVertexNormals();
    return g;
  }, [hullShape]);

  const domeXLocal = [51, 17, -17] as const;

  // Deck equipment positions (berth side = -Z in ship-local with rotation)
  const winchPositions: { pos: [number, number, number]; single: boolean }[] = [
    { pos: [-80, 5.25, -8.8], single: false },
    { pos: [-80, 5.25, 8.8], single: false },
    { pos: [-66, 5.25, -9.8], single: false },
    { pos: [-66, 5.25, 9.8], single: false },
    { pos: [-38, 5.25, -9.6], single: true },
    { pos: [-38, 5.25, 9.6], single: true },
    { pos: [38, 5.25, -9.6], single: true },
    { pos: [38, 5.25, 9.6], single: true },
    { pos: [64, 5.25, -9.6], single: false },
    { pos: [64, 5.25, 9.6], single: false },
    { pos: [76, 5.25, -7.8], single: false },
    { pos: [76, 5.25, 7.8], single: false },
  ];

  const bittPositions: [number, number, number][] = [
    [-84, 5.1, -11.0], [-84, 5.1, 11.0],
    [-68, 5.1, -11.0], [-68, 5.1, 11.0],
    [-42, 5.1, -11.0], [-42, 5.1, 11.0],
    [42, 5.1, -11.0], [42, 5.1, 11.0],
    [64, 5.1, -11.0], [64, 5.1, 11.0],
    [80, 5.1, -10.6], [80, 5.1, 10.6],
  ];

  const fairleadPositions: [number, number, number][] = [
    [-86, 5.18, -12.8], [-86, 5.18, 12.8],
    [-70, 5.18, -12.8], [-70, 5.18, 12.8],
    [-44, 5.18, -12.8], [-44, 5.18, 12.8],
    [44, 5.18, -12.8], [44, 5.18, 12.8],
    [64, 5.18, -12.8], [64, 5.18, 12.8],
    [82, 5.18, -11.8], [82, 5.18, 11.8],
  ];

  return (
    <group ref={shipRef} position={[positionX, 2, shipZ]} rotation={[0, Math.PI, 0]}>
      {/* Hull */}
      <mesh geometry={hullGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -4.0, 0]} castShadow>
        <meshStandardMaterial color="#e07040" roughness={0.68} metalness={0.05} />
      </mesh>

      {/* Deck */}
      <mesh geometry={deckGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 4.1, 0]} scale={[0.96, 0.96, 1]} castShadow receiveShadow>
        <meshStandardMaterial color="#e87848" roughness={0.72} metalness={0.03} />
      </mesh>


      {/* LNG Moss-type cargo domes */}
      {domeXLocal.map((lx, i) => (
        <group key={i} position={[lx, 5.2, 0]}>
          {/* Skirt base */}
          <mesh castShadow>
            <cylinderGeometry args={[9.4, 9.4, 0.5, 72]} />
            <meshStandardMaterial color="#e8e0d0" roughness={0.6} metalness={0.1} />
          </mesh>
          {/* Rim */}
          <mesh position={[0, 0.24, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[9.4, 0.16, 8, 96]} />
            <meshStandardMaterial color="#e8e0d0" roughness={0.6} metalness={0.1} />
          </mesh>
          {/* Hemisphere dome - sits directly on skirt */}
          <mesh position={[0, 0.25, 0]} castShadow>
            <sphereGeometry args={[9.4, 48, 28, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshPhysicalMaterial
              color="#ffd8c5"
              roughness={0.2}
              metalness={0}
              clearcoat={0.46}
              clearcoatRoughness={0.2}
              transparent
              opacity={0.95}
            />
          </mesh>
          {/* Top valve */}
          <mesh position={[0, 9.9, 0]}>
            <cylinderGeometry args={[1.5, 1.5, 2.5, 12]} />
            <meshStandardMaterial color="#ffcc28" roughness={0.45} metalness={0.2} />
          </mesh>
          <pointLight position={[0, 5.0, 0]} intensity={0.12} color="#ffe8c0" distance={30} />
        </group>
      ))}

      {/* Manifold zone indicator */}
      <mesh position={[12, 6.0, 0]} renderOrder={3}>
        <boxGeometry args={[54, 0.08, 6.2]} />
        <meshBasicMaterial color="#18b3ff" transparent opacity={0.1} depthWrite={false} />
      </mesh>

      {/* Deck equipment: Winches */}
      {winchPositions.map((w, i) => (
        <WinchDrum key={`w-${i}`} position={w.pos} single={w.single} />
      ))}

      {/* Deck equipment: Bitts */}
      {bittPositions.map((pos, i) => (
        <Bitt key={`b-${i}`} position={pos} />
      ))}

      {/* Deck equipment: Fairleads/Chocks */}
      {fairleadPositions.map((pos, i) => (
        <Fairlead key={`f-${i}`} position={pos} />
      ))}

      {/* LNG Cargo Transfer Equipment (berth side) */}
      <LNGCargoTransferEquipment side={-1} />

      {/* Accommodation block — aft */}
      <group position={[-55, 5.2, 0]}>
        <mesh position={[0, 4.6, 0]} castShadow>
          <boxGeometry args={[16, 9.2, 12.6]} />
          <meshStandardMaterial color="#d4cfba" roughness={0.52} />
        </mesh>
        {/* Windows on accommodation */}
        {Array.from({ length: 5 }).map((_, i) => (
          <mesh key={`win-${i}`} position={[-8.2, 10.9, -4.4 + i * 2.2]} castShadow>
            <boxGeometry args={[0.36, 0.82, 1.02]} />
            <meshStandardMaterial color="#202326" roughness={0.55} />
          </mesh>
        ))}
        <mesh position={[-1.5, 11.0, 0]} castShadow>
          <boxGeometry args={[10.8, 5.8, 9.4]} />
          <meshStandardMaterial color="#9f9a84" roughness={0.72} />
        </mesh>
        {/* Bridge windows */}
        {Array.from({ length: 5 }).map((_, i) => (
          <mesh key={`bwin-${i}`} position={[-6.8, 13.2, -4.8 + i * 2.4]} castShadow>
            <boxGeometry args={[0.32, 0.74, 1.05]} />
            <meshStandardMaterial color="#202326" roughness={0.55} />
          </mesh>
        ))}
        <mesh position={[-2.0, 15.8, 0]} castShadow>
          <boxGeometry args={[11.8, 2.2, 10.4]} />
          <meshStandardMaterial color="#d4cfba" roughness={0.52} />
        </mesh>
        {/* Bridge front box */}
        <mesh position={[7.1, 8.0, 0]} castShadow>
          <boxGeometry args={[3.5, 7.8, 4.2]} />
          <meshStandardMaterial color="#202326" roughness={0.55} />
        </mesh>
        {/* Wing wall */}
        <mesh position={[10.2, 4.2, 0]} castShadow>
          <boxGeometry args={[2.1, 11.5, 22.6]} />
          <meshStandardMaterial color="#d4cfba" roughness={0.52} />
        </mesh>
        {/* Funnel */}
        <mesh position={[4, 8.0, 0]} castShadow>
          <cylinderGeometry args={[1.5, 2.1, 8, 16]} />
          <meshStandardMaterial color="#d0c488" roughness={0.6} metalness={0.3} />
        </mesh>
        {/* Mast */}
        <mesh position={[-6.2, 14.5, 0]}>
          <cylinderGeometry args={[0.2, 0.2, 11.5, 8]} />
          <meshStandardMaterial color="#202326" roughness={0.55} />
        </mesh>
        {/* Radar arm */}
        <mesh position={[-6.2, 20.2, 0]}>
          <boxGeometry args={[6.4, 0.38, 0.72]} />
          <meshStandardMaterial color="#202326" roughness={0.55} />
        </mesh>
      </group>

      {/* Bow marking */}
      <mesh position={[76, 4.9, 0]}>
        <boxGeometry args={[2.4, 0.18, 1.2]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
    </group>
  );
}

// ─── Berth Layout (central deck + dolphins + fenders + catwalks) ──────────────

function Catwalk({ x1, z1, x2, z2, width = 4.0 }: { x1: number; z1: number; x2: number; z2: number; width?: number }) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const angle = Math.atan2(dx, dz);
  const mx = (x1 + x2) / 2;
  const mz = (z1 + z2) / 2;

  const pileCount = Math.max(2, Math.floor(len / 30));
  const piles = [];
  for (let p = 0; p < pileCount; p++) {
    const t = (p + 0.5) / pileCount;
    piles.push({ x: x1 + dx * t, z: z1 + dz * t });
  }

  return (
    <group>
      {/* Deck slab */}
      <mesh position={[mx, 1.2, mz]} rotation={[0, angle, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, 0.85, len]} />
        <meshStandardMaterial color="#a8a49a" roughness={0.86} />
      </mesh>
      {/* Handrails both sides */}
      <mesh position={[mx, 2.15, mz]} rotation={[0, angle, 0]}>
        <boxGeometry args={[0.38, 0.65, len]} />
        <meshStandardMaterial color="#d5d4cb" roughness={0.42} metalness={0.22} />
      </mesh>
      {/* Safety rail top */}
      <mesh position={[mx, 2.82, mz]} rotation={[0, angle, 0]}>
        <boxGeometry args={[0.2, 0.35, len]} />
        <meshStandardMaterial color="#202326" roughness={0.55} />
      </mesh>
      {/* Support piles */}
      {piles.map((pile, i) => (
        <mesh key={i} position={[pile.x, -4.5, pile.z]} castShadow>
          <cylinderGeometry args={[0.7, 0.9, 10, 8]} />
          <meshStandardMaterial color="#5a5e60" roughness={0.75} metalness={0.3} />
        </mesh>
      ))}
    </group>
  );
}

function RealisticFender({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      {/* Recessed steel mounting plate */}
      <mesh position={[0, 0, 0.92]} castShadow>
        <boxGeometry args={[8.6, 10.4, 0.42]} />
        <meshStandardMaterial color="#2e3336" roughness={0.42} metalness={0.62} />
      </mesh>
      {/* Main back plate */}
      <mesh position={[0, 0, 0.56]} castShadow>
        <boxGeometry args={[7.7, 9.45, 0.52]} />
        <meshStandardMaterial color="#6f7478" roughness={0.34} metalness={0.72} />
      </mesh>
      {/* Structural steel frame */}
      <mesh position={[0, 4.98, 0.22]}>
        <boxGeometry args={[8.25, 0.34, 0.38]} />
        <meshStandardMaterial color="#2e3336" roughness={0.42} metalness={0.62} />
      </mesh>
      <mesh position={[0, -4.98, 0.22]}>
        <boxGeometry args={[8.25, 0.34, 0.38]} />
        <meshStandardMaterial color="#2e3336" roughness={0.42} metalness={0.62} />
      </mesh>
      <mesh position={[-4.27, 0, 0.22]}>
        <boxGeometry args={[0.36, 9.65, 0.38]} />
        <meshStandardMaterial color="#2e3336" roughness={0.42} metalness={0.62} />
      </mesh>
      <mesh position={[4.27, 0, 0.22]}>
        <boxGeometry args={[0.36, 9.65, 0.38]} />
        <meshStandardMaterial color="#2e3336" roughness={0.42} metalness={0.62} />
      </mesh>
      {/* Rubber cone units */}
      {([-2.55, 2.55] as number[]).map((y, j) => (
        <group key={j}>
          {/* Rear ring */}
          <mesh position={[0, y, 0.10]}>
            <torusGeometry args={[1.78, 0.18, 12, 64]} />
            <meshStandardMaterial color="#111315" roughness={0.88} metalness={0.02} />
          </mesh>
          {/* Cone */}
          <mesh position={[0, y, -0.76]} rotation={[-Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[1.05, 1.86, 3.05, 64]} />
            <meshStandardMaterial color="#111315" roughness={0.88} metalness={0.02} />
          </mesh>
          {/* Front ring */}
          <mesh position={[0, y, -2.32]}>
            <torusGeometry args={[1.18, 0.15, 12, 56]} />
            <meshStandardMaterial color="#111315" roughness={0.88} metalness={0.02} />
          </mesh>
          {/* Steel washers */}
          <mesh position={[0, y, 0.18]} rotation={[-Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[1.95, 1.95, 0.10, 48]} />
            <meshStandardMaterial color="#6f7478" roughness={0.34} metalness={0.72} />
          </mesh>
          <mesh position={[0, y, -2.48]} rotation={[-Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[1.36, 1.36, 0.10, 48]} />
            <meshStandardMaterial color="#6f7478" roughness={0.34} metalness={0.72} />
          </mesh>
        </group>
      ))}
      {/* Steel panel behind UHMW face */}
      <mesh position={[0, 0, -2.78]} castShadow>
        <boxGeometry args={[8.9, 10.7, 0.46]} />
        <meshStandardMaterial color="#2e3336" roughness={0.42} metalness={0.62} />
      </mesh>
      {/* UHMW face panel */}
      <mesh position={[0, 0, -3.05]} castShadow>
        <boxGeometry args={[8.55, 10.35, 0.34]} />
        <meshStandardMaterial color="#f2eee0" roughness={0.30} metalness={0.02} />
      </mesh>
      {/* UHMW rubbing pads */}
      {[-3.75, -1.25, 1.25, 3.75].map((y) => (
        <mesh key={y} position={[0, y, -3.28]}>
          <boxGeometry args={[8.78, 0.42, 0.16]} />
          <meshStandardMaterial color="#f2eee0" roughness={0.30} metalness={0.02} />
        </mesh>
      ))}
      {[-3.05, 0, 3.05].map((x) => (
        <mesh key={x} position={[x, 0, -3.30]}>
          <boxGeometry args={[0.42, 10.1, 0.16]} />
          <meshStandardMaterial color="#f2eee0" roughness={0.30} metalness={0.02} />
        </mesh>
      ))}
      {/* Yellow visibility marks */}
      <mesh position={[0, 5.34, -2.96]}>
        <boxGeometry args={[8.9, 0.18, 0.16]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      <mesh position={[0, -5.34, -2.96]}>
        <boxGeometry args={[8.9, 0.18, 0.16]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      <mesh position={[-4.55, 0, -2.96]}>
        <boxGeometry args={[0.18, 10.5, 0.16]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      <mesh position={[4.55, 0, -2.96]}>
        <boxGeometry args={[0.18, 10.5, 0.16]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
    </group>
  );
}

function QuickReleaseHookSet({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      {/* Octagonal platform */}
      <mesh position={[0, 0.25, 0]} rotation={[0, Math.PI / 8, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[7.8, 7.8, 2.2, 8]} />
        <meshStandardMaterial color="#b0aca2" roughness={0.86} />
      </mesh>
      {/* White top */}
      <mesh position={[0, 1.75, 0]} rotation={[0, Math.PI / 8, 0]}>
        <cylinderGeometry args={[4.5, 4.5, 0.42, 8]} />
        <meshStandardMaterial color="#d4cfba" roughness={0.52} />
      </mesh>
      {/* Central post */}
      <mesh position={[0, 2.25, 0]}>
        <cylinderGeometry args={[0.95, 0.95, 0.8, 16]} />
        <meshStandardMaterial color="#202326" roughness={0.55} />
      </mesh>
      {/* Triple quick release hooks */}
      {([-2.8, 0, 2.8] as number[]).map((hx, j) => (
        <group key={j}>
          {/* Base block */}
          <mesh position={[hx, 3.15, -0.55]} castShadow>
            <boxGeometry args={[2.25, 0.42, 1.25]} />
            <meshStandardMaterial color="#202326" roughness={0.55} />
          </mesh>
          {/* Post */}
          <mesh position={[hx, 3.95, -0.55]} castShadow>
            <cylinderGeometry args={[0.28, 0.28, 1.35, 18]} />
            <meshStandardMaterial color="#202326" roughness={0.55} />
          </mesh>
          {/* Hook */}
          <mesh position={[hx, 4.72, -1.05]} rotation={[Math.PI / 2, 0, Math.PI * 0.25]}>
            <torusGeometry args={[0.55, 0.10, 8, 32, Math.PI * 1.35]} />
            <meshStandardMaterial color="#ffc928" roughness={0.45} />
          </mesh>
          {/* Hook plate */}
          <mesh position={[hx, 4.64, -1.48]} castShadow>
            <boxGeometry args={[0.95, 0.16, 0.26]} />
            <meshStandardMaterial color="#ffc928" roughness={0.45} />
          </mesh>
        </group>
      ))}
      {/* Safety rails */}
      <mesh position={[0, 3.05, -4.8]}>
        <boxGeometry args={[8.6, 0.18, 0.22]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      <mesh position={[-4.55, 3.05, 0]}>
        <boxGeometry args={[0.22, 0.18, 8.6]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      <mesh position={[4.55, 3.05, 0]}>
        <boxGeometry args={[0.22, 0.18, 8.6]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      {/* Support piles */}
      {([0, 72, 144, 216, 288] as number[]).map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <mesh key={deg} position={[Math.sin(rad) * 4.5, -5.5, Math.cos(rad) * 4.5]} castShadow>
            <cylinderGeometry args={[0.9, 1.1, 10, 8]} />
            <meshStandardMaterial color="#5a5e60" roughness={0.75} metalness={0.3} />
          </mesh>
        );
      })}
    </group>
  );
}

function BerthLayout({ positionX }: { positionX: number }) {
  const sx = positionX;
  const deckCenterZ = 47;
  const bdZ = 53;

  return (
    <group>
      {/* Central berth deck */}
      <mesh position={[sx, 0.35, deckCenterZ]} receiveShadow castShadow>
        <boxGeometry args={[64, 2.8, 42]} />
        <meshStandardMaterial color="#b0aca2" roughness={0.86} />
      </mesh>
      {/* Support pillars under berth deck */}
      {([-24, -12, 0, 12, 24] as number[]).map((dx) =>
        ([-6, 6] as number[]).map((dz) => (
          <mesh key={`pile-${dx}-${dz}`} position={[sx + dx, -5, deckCenterZ + dz]} castShadow>
            <cylinderGeometry args={[1.2, 1.4, 10, 10]} />
            <meshStandardMaterial color="#5a5e60" roughness={0.75} metalness={0.3} />
          </mesh>
        ))
      )}
      {/* Expansion joints */}
      {([-24, -16, -8, 0, 8, 16, 24] as number[]).map((x) => (
        <mesh key={`joint-${x}`} position={[sx + x, 1.93, deckCenterZ]}>
          <boxGeometry args={[0.08, 0.08, 39]} />
          <meshStandardMaterial color="#c9c8bf" roughness={0.5} metalness={0.3} />
        </mesh>
      ))}
      {/* Cross joints */}
      {([6, 13, 20, 27, 34] as number[]).map((z) => (
        <mesh key={`cj-${z}`} position={[sx, 1.92, deckCenterZ - 21 + z]}>
          <boxGeometry args={[61, 0.075, 0.08]} />
          <meshStandardMaterial color="#c9c8bf" roughness={0.5} metalness={0.3} />
        </mesh>
      ))}
      {/* Safety kerbs */}
      <mesh position={[sx, 2.1, deckCenterZ + 20.6]}>
        <boxGeometry args={[62, 0.18, 0.28]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      <mesh position={[sx - 31, 2.02, deckCenterZ]}>
        <boxGeometry args={[0.28, 0.18, 39.5]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>
      <mesh position={[sx + 31, 2.02, deckCenterZ]}>
        <boxGeometry args={[0.28, 0.18, 39.5]} />
        <meshStandardMaterial color="#ffc928" roughness={0.45} />
      </mesh>

      {/* Breasting dolphins with realistic fenders */}
      {([-30, -10, 10, 30] as number[]).map((dx, i) => (
        <group key={`bd-${i}`} position={[sx + dx, 0, bdZ]}>
          {/* Support piles */}
          {([-4, 4] as number[]).map((px) =>
            ([-3, 3] as number[]).map((pz) => (
              <mesh key={`bp-${px}-${pz}`} position={[px, -5.5, pz]} castShadow>
                <cylinderGeometry args={[0.9, 1.1, 10, 8]} />
                <meshStandardMaterial color="#5a5e60" roughness={0.75} metalness={0.3} />
              </mesh>
            ))
          )}
          {/* Concrete dolphin */}
          <mesh position={[0, 0.35, 0]} castShadow receiveShadow>
            <boxGeometry args={[13.5, 2.4, 12.5]} />
            <meshStandardMaterial color="#b0aca2" roughness={0.86} />
          </mesh>
          <mesh position={[0, 2.0, 1.2]}>
            <boxGeometry args={[10.6, 0.42, 8.8]} />
            <meshStandardMaterial color="#d4cfba" roughness={0.52} />
          </mesh>
          {/* Safety kerb */}
          <mesh position={[0, 2.36, -6.05]}>
            <boxGeometry args={[11.7, 0.22, 0.34]} />
            <meshStandardMaterial color="#ffc928" roughness={0.45} />
          </mesh>
          <mesh position={[-6.0, 2.36, 0.8]}>
            <boxGeometry args={[0.34, 0.22, 8.2]} />
            <meshStandardMaterial color="#ffc928" roughness={0.45} />
          </mesh>
          <mesh position={[6.0, 2.36, 0.8]}>
            <boxGeometry args={[0.34, 0.22, 8.2]} />
            <meshStandardMaterial color="#ffc928" roughness={0.45} />
          </mesh>
          {/* Realistic fender assembly */}
          <RealisticFender position={[0, 2.65, -1.15]} />
        </group>
      ))}

      {/* Intermediate platforms */}
      {([-48, 48] as number[]).map((dx, i) => (
        <group key={`pad-${i}`} position={[sx + dx, 0, 38]}>
          <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
            <boxGeometry args={[18, 2.4, 17]} />
            <meshStandardMaterial color="#b0aca2" roughness={0.86} />
          </mesh>
          <mesh position={[0, 2.0, 0]}>
            <boxGeometry args={[13, 0.45, 12]} />
            <meshStandardMaterial color="#d4cfba" roughness={0.52} />
          </mesh>
          {/* Support piles */}
          {([-5, 5] as number[]).map((px) =>
            ([-4, 4] as number[]).map((pz) => (
              <mesh key={`p-${px}-${pz}`} position={[px, -5.5, pz]} castShadow>
                <cylinderGeometry args={[1.0, 1.2, 10, 8]} />
                <meshStandardMaterial color="#5a5e60" roughness={0.75} metalness={0.3} />
              </mesh>
            ))
          )}
          {/* Quick release hooks on intermediate pads */}
          <QuickReleaseHookSet position={[0, 0, 0]} />
        </group>
      ))}

      {/* Mooring dolphins with quick release hooks */}
      {([
        [sx - 168, 38],
        [sx - 125, 35],
        [sx - 78, 35],
        [sx + 78, 35],
        [sx + 125, 35],
        [sx + 168, 38],
      ] as [number, number][]).map(([x, z], i) => (
        <QuickReleaseHookSet key={`md-${i}`} position={[x, 0, z]} />
      ))}

      {/* Catwalks */}
      <Catwalk x1={sx - 30} z1={42} x2={sx - 48} z2={38} />
      <Catwalk x1={sx + 30} z1={42} x2={sx + 48} z2={38} />
      <Catwalk x1={sx - 48} z1={38} x2={sx - 78} z2={35} />
      <Catwalk x1={sx + 48} z1={38} x2={sx + 78} z2={35} />
      <Catwalk x1={sx - 78} z1={35} x2={sx - 125} z2={35} />
      <Catwalk x1={sx + 78} z1={35} x2={sx + 125} z2={35} />
      <Catwalk x1={sx - 125} z1={35} x2={sx - 168} z2={38} />
      <Catwalk x1={sx + 125} z1={35} x2={sx + 168} z2={38} />
      {/* Shore access trestle */}
      <Catwalk x1={sx + 8} z1={38} x2={sx + 68} z2={20} width={4.8} />
      {/* Intermediate landing */}
      <mesh position={[sx + 68, 0.2, 18]} receiveShadow castShadow>
        <boxGeometry args={[16, 2.0, 14]} />
        <meshStandardMaterial color="#aaa99f" roughness={0.86} />
      </mesh>
      <Catwalk x1={sx + 68} z1={20} x2={sx + 118} z2={-5} width={4.8} />
      {/* Shore landing */}
      <mesh position={[sx + 118, 0.2, -5]} receiveShadow castShadow>
        <boxGeometry args={[16, 2.0, 11]} />
        <meshStandardMaterial color="#aaa99f" roughness={0.86} />
      </mesh>
      {/* Secondary trestle */}
      <Catwalk x1={sx + 57} z1={16} x2={sx + 43} z2={0} width={3.1} />
      <mesh position={[sx + 41, 0.2, -2]} receiveShadow castShadow>
        <boxGeometry args={[12, 1.8, 9]} />
        <meshStandardMaterial color="#aaa99f" roughness={0.86} />
      </mesh>
    </group>
  );
}

// ─── Mooring Lines ────────────────────────────────────────────────────────────

function MooringLineComponent({ line }: { line: MooringLine }) {
  const { bollard, fairlead, color, status } = line;

  const tubeGeometry = useMemo(() => {
    const start = new THREE.Vector3(fairlead.x, fairlead.y, fairlead.z);
    const end = new THREE.Vector3(bollard.x, bollard.y, bollard.z);
    const mid = start.clone().lerp(end, 0.5);
    mid.y -= Math.max(2, start.distanceTo(end) * 0.06);
    const curve = new THREE.CatmullRomCurve3([start, mid, end]);
    return new THREE.TubeGeometry(curve, 24, 0.18, 8, false);
  }, [bollard, fairlead]);

  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (!matRef.current || status !== "critical") return;
    matRef.current.emissiveIntensity = 0.3 + Math.sin(clock.getElapsedTime() * 4) * 0.25;
  });

  return (
    <mesh geometry={tubeGeometry}>
      <meshStandardMaterial
        ref={matRef}
        color={color}
        emissive={color}
        emissiveIntensity={status === "critical" ? 0.5 : status === "warning" ? 0.2 : 0.05}
        roughness={0.4}
        metalness={0.1}
      />
    </mesh>
  );
}

// ─── Wind Particles ───────────────────────────────────────────────────────────

function WindParticles({ windSpeed, windDirection }: { windSpeed: number; windDirection: number }) {
  const COUNT = 300;
  const positions = useRef(new Float32Array(COUNT * 3));
  const pointsRef = useRef<THREE.Points>(null);

  useEffect(() => {
    const arr = positions.current;
    for (let i = 0; i < COUNT; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 800;
      arr[i * 3 + 1] = Math.random() * 30 + 5;
      arr[i * 3 + 2] = Math.random() * 400;
    }
  }, []);

  const dirRad = (windDirection * Math.PI) / 180;
  const speed = windSpeed / 90;

  useFrame(() => {
    if (!pointsRef.current || windSpeed < 1) return;
    const arr = pointsRef.current.geometry.attributes.position.array as Float32Array;
    for (let i = 0; i < COUNT; i++) {
      arr[i * 3] += Math.sin(dirRad) * speed * 4.5;
      arr[i * 3 + 2] += Math.cos(dirRad) * speed * 4.5;
      if (arr[i * 3] > 400) arr[i * 3] = -400;
      if (arr[i * 3] < -400) arr[i * 3] = 400;
      if (arr[i * 3 + 2] > 410) arr[i * 3 + 2] = -10;
      if (arr[i * 3 + 2] < -10) arr[i * 3 + 2] = 410;
    }
    pointsRef.current.geometry.attributes.position.needsUpdate = true;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={COUNT} array={positions.current} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial color="#c8f0f8" size={1.8} transparent opacity={Math.min(0.8, windSpeed / 35)} sizeAttenuation />
    </points>
  );
}

// ─── Current Arrows ───────────────────────────────────────────────────────────

function CurrentArrows({ currentSpeed, currentDirection }: { currentSpeed: number; currentDirection: number }) {
  const dirRad = (currentDirection * Math.PI) / 180;
  return (
    <group>
      {([-240, -120, 0, 120, 240] as number[]).map((x) => (
        <group key={x} position={[x, 0.3, 200]} rotation={[0, -dirRad, 0]}>
          <mesh position={[0, 0, 0]}>
            <cylinderGeometry args={[0.4, 0.4, currentSpeed * 8, 6]} />
            <meshStandardMaterial color="#4dd9c0" emissive="#4dd9c0" emissiveIntensity={0.4} transparent opacity={0.7} />
          </mesh>
          <mesh position={[0, currentSpeed * 4 + 2, 0]}>
            <coneGeometry args={[1.5, 4, 8]} />
            <meshStandardMaterial color="#4dd9c0" emissive="#4dd9c0" emissiveIntensity={0.4} transparent opacity={0.7} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ─── Camera ───────────────────────────────────────────────────────────────────

function CameraRig() {
  const { camera } = useThree();
  useEffect(() => {
    camera.position.set(-112, 58, -42);
    camera.lookAt(0, 8, 62);
  }, [camera]);
  return null;
}

// ─── Interactive Mooring Point Markers ────────────────────────────────────────

function DolphinMarker({
  point,
  selected,
  joinMode,
  onClick,
}: {
  point: MooringPoint;
  selected: boolean;
  joinMode: boolean;
  onClick: (point: MooringPoint) => void;
}) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current || !joinMode) return;
    ref.current.scale.setScalar(1 + Math.sin(clock.getElapsedTime() * 3) * 0.15);
  });

  return (
    <mesh
      ref={ref}
      position={[point.position.x, point.position.y + 6, point.position.z]}
      onClick={(e) => { e.stopPropagation(); onClick(point); }}
      visible={joinMode}
    >
      <sphereGeometry args={[4, 16, 12]} />
      <meshBasicMaterial
        color={selected ? "#00ff88" : "#ffd21f"}
        transparent
        opacity={selected ? 0.85 : 0.6}
        depthWrite={false}
      />
    </mesh>
  );
}

function FairleadMarker({
  point,
  selected,
  joinMode,
  onClick,
}: {
  point: MooringPoint;
  selected: boolean;
  joinMode: boolean;
  onClick: (point: MooringPoint) => void;
}) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current || !joinMode) return;
    ref.current.scale.setScalar(1 + Math.sin(clock.getElapsedTime() * 4) * 0.12);
  });

  return (
    <mesh
      ref={ref}
      position={[point.position.x, point.position.y + 3, point.position.z]}
      onClick={(e) => { e.stopPropagation(); onClick(point); }}
      visible={joinMode}
    >
      <sphereGeometry args={[3, 16, 12]} />
      <meshBasicMaterial
        color={selected ? "#00ff88" : "#ff6040"}
        transparent
        opacity={selected ? 0.85 : 0.6}
        depthWrite={false}
      />
    </mesh>
  );
}

// ─── Scene ────────────────────────────────────────────────────────────────────

interface BerthSceneProps {
  lines: MooringLine[];
  environment: EnvironmentState;
  ship: ShipState;
  dolphins?: MooringPoint[];
  fairleads?: MooringPoint[];
  joinMode?: boolean;
  onAddLine?: (dolphinId: string, fairleadId: string) => void;
}

function SceneContent({ lines, environment, ship, dolphins, fairleads, joinMode, onAddLine }: BerthSceneProps) {
  const [selectedDolphin, setSelectedDolphin] = useState<MooringPoint | null>(null);
  const [selectedFairlead, setSelectedFairlead] = useState<MooringPoint | null>(null);

  const handleDolphinClick = useCallback((point: MooringPoint) => {
    if (!joinMode) return;
    setSelectedDolphin(point);
    // If fairlead already selected, create line
    if (selectedFairlead && onAddLine) {
      onAddLine(point.id, selectedFairlead.id);
      setSelectedDolphin(null);
      setSelectedFairlead(null);
    }
  }, [joinMode, selectedFairlead, onAddLine]);

  const handleFairleadClick = useCallback((point: MooringPoint) => {
    if (!joinMode) return;
    setSelectedFairlead(point);
    // If dolphin already selected, create line
    if (selectedDolphin && onAddLine) {
      onAddLine(selectedDolphin.id, point.id);
      setSelectedDolphin(null);
      setSelectedFairlead(null);
    }
  }, [joinMode, selectedDolphin, onAddLine]);

  // Reset selection when join mode is turned off
  useEffect(() => {
    if (!joinMode) {
      setSelectedDolphin(null);
      setSelectedFairlead(null);
    }
  }, [joinMode]);

  return (
    <>
      <CameraRig />
      <OrbitControls
        target={[0, 8, 62]}
        maxPolarAngle={Math.PI / 1.9}
        minDistance={4}
        maxDistance={900}
        enablePan
        enableDamping
        zoomSpeed={1.45}
        panSpeed={1.25}
      />

      <fog attach="fog" args={["#9bd8ec", 400, 1600]} />

      <SkyGradient />
      <SunGlint />

      {/* Lighting */}
      <hemisphereLight args={[0xffffff, 0x12677a, 1.1]} />
      <directionalLight
        position={[-120, 150, -82]}
        intensity={3.1}
        color="#fff7df"
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-camera-left={-230}
        shadow-camera-right={230}
        shadow-camera-top={180}
        shadow-camera-bottom={-180}
        shadow-camera-near={5}
        shadow-camera-far={420}
        shadow-bias={-0.00018}
      />
      <directionalLight position={[115, 60, 110]} intensity={0.85} color="#8ad8ff" />

      <Ocean environment={environment} />
      <BerthLayout positionX={ship.positionX} />
      <LNGTanker positionX={ship.positionX} gapZ={ship.gapZ} environment={environment} />

      {lines.map((line) => (
        <MooringLineComponent key={line.id} line={line} />
      ))}

      {/* Interactive dolphin markers */}
      {dolphins?.map((dp) => (
        <DolphinMarker
          key={dp.id}
          point={dp}
          selected={selectedDolphin?.id === dp.id}
          joinMode={!!joinMode}
          onClick={handleDolphinClick}
        />
      ))}

      {/* Interactive fairlead markers */}
      {fairleads?.map((fl) => (
        <FairleadMarker
          key={fl.id}
          point={fl}
          selected={selectedFairlead?.id === fl.id}
          joinMode={!!joinMode}
          onClick={handleFairleadClick}
        />
      ))}

      <WindParticles windSpeed={environment.windSpeed} windDirection={environment.windDirection} />
      {environment.currentSpeed > 0.3 && (
        <CurrentArrows currentSpeed={environment.currentSpeed} currentDirection={environment.currentDirection} />
      )}
    </>
  );
}

export default function BerthScene({ lines, environment, ship, dolphins, fairleads, joinMode, onAddLine }: BerthSceneProps) {
  return (
    <Canvas
      shadows
      gl={{ antialias: true, alpha: false }}
      style={{ width: "100%", height: "100%" }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.08;
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
    >
      <PerspectiveCamera makeDefault fov={42} near={0.1} far={3000} />
      <SceneContent
        lines={lines}
        environment={environment}
        ship={ship}
        dolphins={dolphins}
        fairleads={fairleads}
        joinMode={joinMode}
        onAddLine={onAddLine}
      />
    </Canvas>
  );
}
