import { useThree } from '@react-three/fiber';
import { ThreeCanvas } from '@remotion/three';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import * as THREE from 'three';

const CameraSetup: React.FC<{ position: [number, number, number]; target: [number, number, number] }> = ({
  position,
  target,
}) => {
  const { camera } = useThree();
  camera.position.set(...position);
  camera.lookAt(...target);
  return null;
};

// A single angled leg beam
const Leg: React.FC<{
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  fromY: number;
  toY: number;
  thickness: number;
  color: string;
}> = ({ fromX, fromZ, toX, toZ, fromY, toY, thickness, color }) => {
  const from = new THREE.Vector3(fromX, fromY, fromZ);
  const to = new THREE.Vector3(toX, toY, toZ);
  const mid = from.clone().add(to).multiplyScalar(0.5);
  const dir = to.clone().sub(from);
  const len = dir.length();

  const quaternion = new THREE.Quaternion();
  quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());

  return (
    <mesh position={[mid.x, mid.y, mid.z]} quaternion={quaternion}>
      <cylinderGeometry args={[thickness, thickness * 1.4, len, 6]} />
      <meshStandardMaterial color={color} metalness={0.7} roughness={0.3} />
    </mesh>
  );
};

// Cross-beam ring at a given Y, radius
const Ring: React.FC<{ y: number; radius: number; thickness: number; color: string }> = ({
  y,
  radius,
  thickness,
  color,
}) => {
  return (
    <mesh position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[radius, thickness, 8, 32]} />
      <meshStandardMaterial color={color} metalness={0.7} roughness={0.3} />
    </mesh>
  );
};

const TowerModel: React.FC<{ frame: number; startFrame: number }> = ({ frame, startFrame }) => {
  const localFrame = frame - startFrame;

  const rotationY = interpolate(localFrame, [0, 300], [0, Math.PI * 2], {
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.quad),
  });

  const scale = interpolate(localFrame, [0, 40], [0, 1], {
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.back(1.4)),
  });

  const color = '#8ba3b8';
  const dark = '#5c7a8a';
  const spread = 0.75;
  const mid = 0.25;

  // Base of legs (Y=0) and first floor (Y=1.4)
  const legs1 = [
    { fx: -spread, fz: -spread, tx: -mid, tz: -mid },
    { fx: spread, fz: -spread, tx: mid, tz: -mid },
    { fx: spread, fz: spread, tx: mid, tz: mid },
    { fx: -spread, fz: spread, tx: -mid, tz: mid },
  ];

  // Second floor leg positions (Y=1.4 to Y=2.1)
  const mid2 = 0.14;
  const legs2 = [
    { fx: -mid, fz: -mid, tx: -mid2, tz: -mid2 },
    { fx: mid, fz: -mid, tx: mid2, tz: -mid2 },
    { fx: mid, fz: mid, tx: mid2, tz: mid2 },
    { fx: -mid, fz: mid, tx: -mid2, tz: mid2 },
  ];

  return (
    <group rotation={[0, rotationY, 0]} scale={[scale, scale, scale]}>
      {/* Base legs: floor → first floor */}
      {legs1.map((l, i) => (
        <Leg
          key={`leg1-${i}`}
          fromX={l.fx}
          fromZ={l.fz}
          toX={l.tx}
          toZ={l.tz}
          fromY={0}
          toY={1.4}
          thickness={0.045}
          color={color}
        />
      ))}

      {/* First floor platform ring */}
      <Ring y={1.4} radius={0.3} thickness={0.03} color={dark} />

      {/* First floor horizontal cross-beams */}
      <mesh position={[0, 1.4, 0]}>
        <boxGeometry args={[0.6, 0.04, 0.04]} />
        <meshStandardMaterial color={dark} metalness={0.7} roughness={0.3} />
      </mesh>
      <mesh position={[0, 1.4, 0]}>
        <boxGeometry args={[0.04, 0.04, 0.6]} />
        <meshStandardMaterial color={dark} metalness={0.7} roughness={0.3} />
      </mesh>

      {/* Mid legs: first floor → second floor */}
      {legs2.map((l, i) => (
        <Leg
          key={`leg2-${i}`}
          fromX={l.fx}
          fromZ={l.fz}
          toX={l.tx}
          toZ={l.tz}
          fromY={1.4}
          toY={2.2}
          thickness={0.03}
          color={color}
        />
      ))}

      {/* Second floor ring */}
      <Ring y={2.2} radius={0.18} thickness={0.025} color={dark} />

      {/* Upper shaft */}
      <mesh position={[0, 2.75, 0]}>
        <cylinderGeometry args={[0.06, 0.13, 1.1, 8]} />
        <meshStandardMaterial color={color} metalness={0.7} roughness={0.3} />
      </mesh>

      {/* Spire */}
      <mesh position={[0, 3.5, 0]}>
        <cylinderGeometry args={[0.005, 0.04, 0.6, 6]} />
        <meshStandardMaterial color={dark} metalness={0.8} roughness={0.2} />
      </mesh>

      {/* Antenna tip */}
      <mesh position={[0, 3.85, 0]}>
        <cylinderGeometry args={[0.003, 0.003, 0.3, 4]} />
        <meshStandardMaterial color="#ccddee" metalness={0.9} roughness={0.1} />
      </mesh>

      {/* Base arches decorative */}
      <mesh position={[0, 0.7, 0]}>
        <torusGeometry args={[0.52, 0.02, 6, 32, Math.PI]} />
        <meshStandardMaterial color={dark} metalness={0.6} roughness={0.4} />
      </mesh>
    </group>
  );
};

export const EiffelTowerOverlay: React.FC<{ startFrame: number }> = ({ startFrame }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  const localFrame = frame - startFrame;

  const opacity = interpolate(localFrame, [0, 25], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.quad),
  });

  const bgOpacity = interpolate(localFrame, [0, 40], [0, 0.88], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const cameraY = interpolate(localFrame, [0, 60], [2.5, 1.8], {
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.quad),
  });

  return (
    <AbsoluteFill style={{ opacity }}>
      {/* Dark cinematic overlay behind the tower */}
      <AbsoluteFill
        style={{
          background: `rgba(8,16,32,${bgOpacity})`,
        }}
      />

      <ThreeCanvas width={width} height={height}>
        <ambientLight intensity={0.3} />
        <directionalLight position={[3, 5, 3]} intensity={1.2} color="#e8d5a0" />
        <directionalLight position={[-3, 2, -2]} intensity={0.4} color="#6090cc" />
        <pointLight position={[0, 2, 2]} intensity={0.8} color="#ffcc66" distance={10} />

        <CameraSetup position={[1.5, cameraY, 4]} target={[0, 1.8, 0]} />

        <TowerModel frame={frame} startFrame={startFrame} />
      </ThreeCanvas>

      {/* Paris label */}
      <div
        style={{
          position: 'absolute',
          bottom: 60,
          left: 0,
          right: 0,
          textAlign: 'center',
          fontFamily: 'Georgia, serif',
          fontSize: 52,
          color: '#f0e8d0',
          textShadow: '0 2px 20px rgba(0,0,0,0.9)',
          letterSpacing: 8,
          opacity: interpolate(localFrame, [20, 50], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          }),
        }}
      >
        PARIS
      </div>
    </AbsoluteFill>
  );
};
