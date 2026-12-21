import * as THREE from 'three';
import { getMissingOuterRegionsForCore, REGIONS } from '../core/regions';
import { GameSaveState } from '../core/types';
import { getTerrainHeight, WATER_LEVEL, WORLD_HALF_EXTENT } from '../core/worldData';
import { SimpleCollider } from './WorldScene';

// Pre-allocated vectors to avoid per-frame allocations
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _echoTarget = new THREE.Vector3();

export class PlayerController {
  public readonly travelerGroup = new THREE.Group();
  public readonly echoGroup = new THREE.Group();

  public position = new THREE.Vector3(-88, 2, -112);
  public velocity = new THREE.Vector3();
  public yaw = Math.PI * 0.75;
  public isGrounded = true;
  public isSprinting = false;
  public isGliding = false;
  private hasUsedAirLeap = false;

  // Orbit camera parameters
  public cameraYaw = Math.PI * 0.75;
  public cameraPitch = 0.34;
  public cameraDistance = 8.8;

  // Input states
  private keysDown = new Set<string>();
  private touchMoveVector = { x: 0, y: 0 };
  private touchSprint = false;
  private touchJumpHeld = false;
  private isPointerDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Character animated parts
  private cloakMesh!: THREE.Mesh;
  private scarfMesh!: THREE.Mesh;
  private glideWings!: THREE.Group;
  private staffGem!: THREE.Mesh;
  private echoRingA!: THREE.Mesh;
  private echoRingB!: THREE.Mesh;
  private boundaryNoticeCooldown = 0;

  public movementEnabled = true;

  constructor(
    scene: THREE.Scene,
    private readonly domElement: HTMLElement,
    private readonly onBoundaryNotice: (msg: string) => void,
    private readonly onJumpChime: (isDoubleLeap: boolean) => void
  ) {
    this.buildTravelerMesh();
    this.buildEchoCompanionMesh();
    scene.add(this.travelerGroup);
    scene.add(this.echoGroup);

    this.position.y = getTerrainHeight(this.position.x, this.position.z);
    this.travelerGroup.position.copy(this.position);
    this.echoGroup.position.set(this.position.x + 1.6, this.position.y + 2.2, this.position.z - 1.2);

    this.bindInputEvents();
  }

  private buildTravelerMesh(): void {
    // Expressive woven traveler cloak
    this.cloakMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.68, 1.68, 9),
      new THREE.MeshStandardMaterial({
        color: '#2d5a7b',
        roughness: 0.68,
        flatShading: true,
      })
    );
    this.cloakMesh.position.y = 0.88;
    this.travelerGroup.add(this.cloakMesh);

    const mantle = new THREE.Mesh(
      new THREE.ConeGeometry(0.56, 0.65, 9),
      new THREE.MeshStandardMaterial({
        color: '#e8b960',
        roughness: 0.55,
        flatShading: true,
      })
    );
    mantle.position.y = 1.48;
    this.travelerGroup.add(mantle);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.31, 12, 12),
      new THREE.MeshStandardMaterial({ color: '#f2d9c2', roughness: 0.6 })
    );
    head.position.y = 1.92;
    this.travelerGroup.add(head);

    const hood = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 0.48, 8),
      new THREE.MeshStandardMaterial({ color: '#244963', roughness: 0.65, flatShading: true })
    );
    hood.position.set(0, 2.22, -0.04);
    hood.rotation.x = -0.18;
    this.travelerGroup.add(hood);

    // Trailing harmonic scarf
    this.scarfMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.08, 1.05),
      new THREE.MeshStandardMaterial({
        color: '#f2b84b',
        emissive: '#9c681c',
        emissiveIntensity: 0.3,
      })
    );
    this.scarfMesh.position.set(0, 1.56, -0.52);
    this.travelerGroup.add(this.scarfMesh);

    // Chime-staff on traveler's side
    const staff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.055, 2.1, 6),
      new THREE.MeshStandardMaterial({ color: '#78573c', roughness: 0.8 })
    );
    staff.position.set(0.52, 1.15, 0.12);
    staff.rotation.z = -0.1;
    this.travelerGroup.add(staff);

    this.staffGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      new THREE.MeshBasicMaterial({ color: '#7ee8e2' })
    );
    this.staffGem.position.set(0.62, 2.25, 0.12);
    this.travelerGroup.add(this.staffGem);

    // Unfurling Resonance Glide Light-Wings (visible when gliding!)
    this.glideWings = new THREE.Group();
    const wingMat = new THREE.MeshBasicMaterial({
      color: '#8cf7eb',
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
    });
    const leftWing = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 0.72), wingMat);
    leftWing.position.set(-0.95, 1.48, -0.1);
    leftWing.rotation.set(0.25, 0.18, 0.18);
    const rightWing = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 0.72), wingMat);
    rightWing.position.set(0.95, 1.48, -0.1);
    rightWing.rotation.set(0.25, -0.18, -0.18);
    this.glideWings.add(leftWing, rightWing);
    this.glideWings.visible = false;
    this.travelerGroup.add(this.glideWings);
  }

  private buildEchoCompanionMesh(): void {
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      new THREE.MeshBasicMaterial({ color: '#fff3c4' })
    );
    this.echoGroup.add(core);

    const ringMatA = new THREE.MeshBasicMaterial({ color: '#7ee8e2' });
    const ringMatB = new THREE.MeshBasicMaterial({ color: '#ffd166' });

    this.echoRingA = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.04, 6, 20), ringMatA);
    this.echoRingB = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.035, 6, 20), ringMatB);
    this.echoRingB.rotation.x = Math.PI / 2;

    this.echoGroup.add(this.echoRingA, this.echoRingB);
  }

  private bindInputEvents(): void {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      const wasDown = this.keysDown.has(code);
      this.keysDown.add(code);

      if (!this.movementEnabled) return;
      if (code === 'Space' && !wasDown) {
        this.triggerJump();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.isPointerDragging = false;
    });

    this.domElement.addEventListener('pointerdown', (e) => {
      if (e.button === 0 || e.button === 2) {
        this.isPointerDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isPointerDragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      this.cameraYaw -= dx * 0.0055;
      this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + dy * 0.0045, 0.08, 1.15);
    });

    window.addEventListener('pointerup', () => {
      this.isPointerDragging = false;
    });

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (!this.movementEnabled) return;
        this.cameraDistance = THREE.MathUtils.clamp(
          this.cameraDistance + e.deltaY * 0.006,
          4.8,
          16.5
        );
      },
      { passive: true }
    );
  }

  public setTouchMove(x: number, y: number): void {
    this.touchMoveVector.x = x;
    this.touchMoveVector.y = y;
  }

  public rotateCameraByDelta(dx: number, dy: number): void {
    this.cameraYaw -= dx * 0.0065;
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + dy * 0.005, 0.08, 1.15);
  }

  public setTouchSprint(active: boolean): void {
    this.touchSprint = active;
  }

  public setTouchJump(held: boolean): void {
    const justPressed = held && !this.touchJumpHeld;
    this.touchJumpHeld = held;
    if (justPressed && this.movementEnabled) {
      this.triggerJump();
    }
  }

  private canHarmonicLeap = false;
  private canResonanceGlide = false;

  public triggerJump(): void {
    if (this.isGrounded) {
      this.velocity.y = 9.4;
      this.isGrounded = false;
      this.hasUsedAirLeap = false;
      this.onJumpChime(false);
    } else if (this.canHarmonicLeap && !this.hasUsedAirLeap) {
      this.velocity.y = 9.8;
      this.hasUsedAirLeap = true;
      this.onJumpChime(true);
    }
  }

  public teleportTo(x: number, z: number): void {
    const y = Math.max(WATER_LEVEL - 0.1, getTerrainHeight(x, z));
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.isGrounded = true;
    this.travelerGroup.position.copy(this.position);
    this.echoGroup.position.set(x + 1.5, y + 2.2, z + 1.2);
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    colliders: readonly SimpleCollider[],
    state: GameSaveState,
    activeUpdraftLift: number,
    echoPoiHint?: { x: number; z: number } | null
  ): { movedDistance: number; rotatedCamera: boolean } {
    const clampedDt = Math.min(0.05, dt);
    this.boundaryNoticeCooldown = Math.max(0, this.boundaryNoticeCooldown - clampedDt);

    this.canResonanceGlide = state.unlockedAbilities.includes('resonance_glide');
    this.canHarmonicLeap = state.unlockedAbilities.includes('harmonic_leap');

    let inputX = this.touchMoveVector.x;
    let inputZ = this.touchMoveVector.y;
    let rotatedCam = this.isPointerDragging;

    if (this.movementEnabled) {
      if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) inputZ -= 1;
      if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) inputZ += 1;
      if (this.keysDown.has('KeyA')) inputX -= 1;
      if (this.keysDown.has('KeyD')) inputX += 1;

      if (this.keysDown.has('ArrowLeft')) {
        this.cameraYaw += clampedDt * 1.9;
        rotatedCam = true;
      }
      if (this.keysDown.has('ArrowRight')) {
        this.cameraYaw -= clampedDt * 1.9;
        rotatedCam = true;
      }
    } else {
      inputX = 0;
      inputZ = 0;
    }

    const inputLen = Math.hypot(inputX, inputZ);
    if (inputLen > 1) {
      inputX /= inputLen;
      inputZ /= inputLen;
    }

    this.isSprinting =
      this.movementEnabled &&
      inputLen > 0.15 &&
      (this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight') || this.touchSprint);

    // Camera-relative movement direction on XZ plane
    _forward.set(-Math.sin(this.cameraYaw), 0, -Math.cos(this.cameraYaw)).normalize();
    _right.set(Math.cos(this.cameraYaw), 0, -Math.sin(this.cameraYaw)).normalize();

    _moveDir
      .set(0, 0, 0)
      .addScaledVector(_right, inputX)
      .addScaledVector(_forward, -inputZ);

    const speed = this.isSprinting ? 14.8 : this.isGliding ? 12.6 : 9.4;
    let movedDistance = 0;

    if (_moveDir.lengthSq() > 0.001) {
      _moveDir.normalize();
      const stepX = _moveDir.x * speed * clampedDt;
      const stepZ = _moveDir.z * speed * clampedDt;
      this.position.x += stepX;
      this.position.z += stepZ;
      movedDistance = Math.hypot(stepX, stepZ);

      const targetYaw = Math.atan2(_moveDir.x, _moveDir.z);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, clampedDt * 12);
    }

    // Vertical physics: Jump, Resonance Glide, Thermal Updrafts
    const holdingJump =
      this.movementEnabled && (this.keysDown.has('Space') || this.touchJumpHeld);

    if (activeUpdraftLift > 0 && (!this.isGrounded || holdingJump)) {
      this.isGrounded = false;
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, activeUpdraftLift, clampedDt * 4.5);
    }

    this.isGliding =
      !this.isGrounded && this.canResonanceGlide && holdingJump && this.velocity.y < 1.5;

    const gravity = this.isGliding ? -4.5 : -22.5;
    this.velocity.y += gravity * clampedDt;
    if (this.isGliding && this.velocity.y < -2.2) {
      this.velocity.y = -2.2;
    }

    this.position.y += this.velocity.y * clampedDt;

    // Obstacle collider sliding & world boundaries
    this.resolveCollisionsAndGates(colliders, state);

    const groundY = Math.max(WATER_LEVEL - 0.25, getTerrainHeight(this.position.x, this.position.z));
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.isGrounded = true;
      this.isGliding = false;
      this.hasUsedAirLeap = false;
    }

    // Update Traveler visual pose
    this.travelerGroup.position.copy(this.position);
    this.travelerGroup.rotation.y = this.yaw;
    this.glideWings.visible = this.isGliding;

    const bob =
      !state.accessibility.reduceMotion && this.isGrounded && inputLen > 0.15
        ? Math.abs(Math.sin(elapsed * (this.isSprinting ? 13 : 9))) * 0.11
        : 0;
    this.cloakMesh.position.y = 0.88 + bob;
    this.scarfMesh.rotation.x = this.isSprinting ? 0.45 : inputLen > 0.1 ? 0.22 : 0.04;

    // Update Echo Companion smoothly orbiting (or leaning toward POI hint)
    const orbitAngle = elapsed * (state.accessibility.reduceMotion ? 0.25 : 1.15);
    let offsetX = Math.cos(orbitAngle) * 1.65;
    let offsetZ = Math.sin(orbitAngle) * 1.65;
    if (echoPoiHint) {
      const dx = echoPoiHint.x - this.position.x;
      const dz = echoPoiHint.z - this.position.z;
      const d = Math.max(1, Math.hypot(dx, dz));
      offsetX = THREE.MathUtils.lerp(offsetX, (dx / d) * 2.6, 0.65);
      offsetZ = THREE.MathUtils.lerp(offsetZ, (dz / d) * 2.6, 0.65);
    }

    _echoTarget.set(
      this.position.x + offsetX,
      this.position.y + 2.35 + (state.accessibility.reduceMotion ? 0 : Math.sin(elapsed * 2.4) * 0.22),
      this.position.z + offsetZ
    );
    this.echoGroup.position.lerp(_echoTarget, Math.min(1, clampedDt * 5.5));
    this.echoRingA.rotation.y += clampedDt * 2.1;
    this.echoRingB.rotation.z += clampedDt * 1.7;

    // Update Third-Person Camera with terrain clearance
    _camTarget.set(this.position.x, this.position.y + 1.85, this.position.z);
    const horizDist = Math.cos(this.cameraPitch) * this.cameraDistance;
    const vertDist = Math.sin(this.cameraPitch) * this.cameraDistance;

    _desiredCamPos.set(
      _camTarget.x + Math.sin(this.cameraYaw) * horizDist,
      _camTarget.y + vertDist,
      _camTarget.z + Math.cos(this.cameraYaw) * horizDist
    );

    const camTerrainFloor = getTerrainHeight(_desiredCamPos.x, _desiredCamPos.z) + 0.85;
    if (_desiredCamPos.y < camTerrainFloor) {
      _desiredCamPos.y = camTerrainFloor;
    }

    camera.position.lerp(_desiredCamPos, state.accessibility.reduceMotion ? 1 : Math.min(1, clampedDt * 14));
    camera.lookAt(_camTarget);

    return { movedDistance, rotatedCamera: rotatedCam };
  }

  private resolveCollisionsAndGates(
    colliders: readonly SimpleCollider[],
    state: GameSaveState
  ): void {
    this.position.x = THREE.MathUtils.clamp(
      this.position.x,
      -WORLD_HALF_EXTENT + 8,
      WORLD_HALF_EXTENT - 8
    );
    this.position.z = THREE.MathUtils.clamp(
      this.position.z,
      -WORLD_HALF_EXTENT + 8,
      WORLD_HALF_EXTENT - 8
    );

    const playerRadius = 0.75;
    for (const col of colliders) {
      const dx = this.position.x - col.x;
      const dz = this.position.z - col.z;
      const dist = Math.hypot(dx, dz);
      const minDist = col.radius + playerRadius;
      if (dist < minDist && dist > 0.0001) {
        this.position.x = col.x + (dx / dist) * minDist;
        this.position.z = col.z + (dz / dist) * minDist;
      }
    }

    // 1. Sound Core Inner Sanctuary Gate (requires all 5 outer lands restored!)
    const missingForCore = getMissingOuterRegionsForCore({
      learnedMelodies: state.learnedMelodies,
      restoredConduits: state.restoredConduits,
      soundCoreCompleted: state.soundCoreCompleted,
    });
    if (missingForCore.length > 0) {
      const coreCenter = REGIONS.sound_core.center;
      const dx = this.position.x - coreCenter.x;
      const dz = this.position.z - coreCenter.z;
      const d = Math.hypot(dx, dz);
      const sealRadius = 35;
      if (d < sealRadius && d > 0.001) {
        this.position.x = coreCenter.x + (dx / d) * sealRadius;
        this.position.z = coreCenter.z + (dz / d) * sealRadius;
        this.emitBoundaryOnce(
          `The Sound Core’s harmonic seal hums gently—restore ${missingForCore
            .map((r) => REGIONS[r].name)
            .join(', ')} first.`
        );
      }
    }

    // 2. Post-Core Horizon Gates: Amber Dunes & Astral Observatory require Sound Core completion
    if (!state.soundCoreCompleted) {
      const dunes = REGIONS.amber_dunes.center;
      const dDx = this.position.x - dunes.x;
      const dDz = this.position.z - dunes.z;
      const dDist = Math.hypot(dDx, dDz);
      if (dDist < 106 && dDist > 0.001) {
        this.position.x = dunes.x + (dDx / dDist) * 106;
        this.position.z = dunes.z + (dDz / dDist) * 106;
        this.emitBoundaryOnce(
          'A shimmering Mirage Sand-Veil cradles the Amber Dunes. Awaken Harmony at the Sound Core to part the eastern veil.'
        );
      }

      const astral = REGIONS.astral_observatory.center;
      const aDx = this.position.x - astral.x;
      const aDz = this.position.z - astral.z;
      const aDist = Math.hypot(aDx, aDz);
      if (aDist < 104 && aDist > 0.001) {
        this.position.x = astral.x + (aDx / aDist) * 104;
        this.position.z = astral.z + (aDz / aDist) * 104;
        this.emitBoundaryOnce(
          'Starlight mist swirls where the Observatory stairway once stood. Restore the Sound Core to form the ascent.'
        );
      }
    }
  }

  private emitBoundaryOnce(message: string): void {
    if (this.boundaryNoticeCooldown <= 0) {
      this.boundaryNoticeCooldown = 3.5;
      this.onBoundaryNotice(message);
    }
  }
}
