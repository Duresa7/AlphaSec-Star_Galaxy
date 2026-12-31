import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import { MARKER_VIEW } from './markerPictures';
import { developer } from './markerShapes';
import { hangPicture, leaveStudio, nextSitting, PICTURE_SIDE, type Sitting } from './pictureStore';

/** Fewer corners than up close, and still round at this size. */
const DETAIL = 48;

interface Darkroom {
  paper: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  camera: THREE.OrthographicCamera;
  /** Large, so it is only there while pictures are being taken. */
  negative: THREE.WebGLRenderTarget;
  /** Whether a planet has been drawn here, and so nothing is left to build. */
  used: boolean;
}

/** Kept as long as the map. Setting it up for every picture would hold up the page every time. */
function useDarkroom(): Darkroom {
  const [room] = useState(() => {
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), developer());
    paper.frustumCulled = false;
    const negative = new THREE.WebGLRenderTarget(PICTURE_SIDE, PICTURE_SIDE, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    return { paper, camera: new THREE.OrthographicCamera(), negative, used: false };
  });
  useEffect(
    () => () => {
      room.negative.dispose();
      room.paper.geometry.dispose();
      room.paper.material.dispose();
    },
    [room],
  );
  return room;
}

function takePicture(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  { paper, camera: flat, negative }: Darkroom,
) {
  const print = new THREE.WebGLRenderTarget(PICTURE_SIDE, PICTURE_SIDE, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const before = {
    target: gl.getRenderTarget(),
    color: gl.getClearColor(new THREE.Color()),
    alpha: gl.getClearAlpha(),
  };
  gl.setClearColor('#000000', 0);
  gl.setRenderTarget(negative);
  gl.clear();
  gl.render(scene, camera);
  paper.material.uniforms.uNegative.value = negative.texture;
  gl.setRenderTarget(print);
  gl.render(paper, flat);
  gl.setRenderTarget(before.target);
  gl.setClearColor(before.color, before.alpha);
  return print;
}

function Portrait({
  sitting,
  room,
  onDone,
}: {
  sitting: Sitting;
  room: Darkroom;
  onDone: () => void;
}) {
  const { key, appearance, reach } = sitting;
  const gl = useThree((s) => s.gl);
  const [scene] = useState(() => new THREE.Scene());
  const camera = useMemo(() => {
    const view = new THREE.OrthographicCamera(-reach, reach, reach, -reach, 1, 60);
    view.position.set(...MARKER_VIEW.planet.eye);
    view.lookAt(0, 0, 0);
    return view;
  }, [reach]);
  // One with real relief builds itself first, and says when it is there.
  const [there, setThere] = useState(!appearance.world);
  const ready = useRef<boolean>((!appearance.world && room.used) || null);
  const settled = useRef(false);
  // While developing, React sets everything up twice, and what was prepared in between is lost.
  useEffect(() => {
    settled.current = true;
    return () => void (settled.current = false);
  }, []);

  useFrame(() => {
    if (!settled.current || !there) return;
    if (ready.current === null) {
      ready.current = false;
      const go = () => void (ready.current = true);
      // Building how a planet is drawn takes a moment the first time. Nothing waits for it.
      const before = gl.getRenderTarget();
      gl.setRenderTarget(room.negative);
      gl.compileAsync(scene, camera).then(go, go);
      gl.setRenderTarget(before);
    } else if (ready.current) {
      ready.current = false;
      const print = takePicture(gl, scene, camera, room);
      hangPicture(key, print.texture, () => print.dispose());
      room.used ||= !appearance.world;
      onDone();
    }
  });
  return createPortal(
    <>
      {/* A planet brings its own light. These are here so that it is built as it is up close. */}
      <directionalLight />
      <directionalLight />
      <ProceduralPlanet
        appearance={appearance}
        detail={DETAIL}
        rotate={false}
        onReady={() => setThere(true)}
      />
    </>,
    scene,
  );
}

/** Frames between two pictures. Fewer pictures while the map moves, which has to stay smooth. */
const BREAK = { still: 1, moving: 9 };
/** Of its height, how far the camera may drift within a frame and still count as still. */
const DRIFT = 0.0005;
/** Frames without work after which the room is cleared. */
const IDLE = 180;

/** Takes the pictures of planets that have no file of their own, one at a time. */
export function PictureStudio() {
  const [sitting, setSitting] = useState<Sitting | null>(null);
  const room = useDarkroom();
  const idle = useRef(IDLE);
  const seen = useRef(new THREE.Vector3());
  useEffect(() => leaveStudio, []);
  useFrame(({ camera }) => {
    const moving = seen.current.distanceTo(camera.position) > camera.position.y * DRIFT;
    seen.current.copy(camera.position);
    if (sitting) return void (idle.current = 0);
    idle.current += 1;
    if (idle.current === IDLE) room.negative.dispose();
    if (idle.current < (moving ? BREAK.moving : BREAK.still)) return;
    const next = nextSitting();
    if (next) setSitting(next);
  });
  return (
    sitting && (
      <Portrait key={sitting.key} sitting={sitting} room={room} onDone={() => setSitting(null)} />
    )
  );
}
